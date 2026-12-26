import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HOSTED = "https://pg.example/hosted?checkoutId=chk_1";
const CARD = "https://pg.example/card?checkoutId=chk_1";

type Reply = Record<string, unknown> | Error;

async function setup(directReply: Reply) {
  const { privateKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  vi.stubEnv("RM_PRIVATE_KEY", privateKey);
  vi.resetModules();
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (url.endsWith("/v1/token")) return Response.json({ accessToken: "t", expiresIn: 3600 });
    if (url.endsWith("/v3/payment/online")) {
      return Response.json({ code: "SUCCESS", item: { url: HOSTED, checkoutId: "chk_1" } });
    }
    if (directReply instanceof Error) throw directReply;
    return Response.json(directReply);
  });
  const { createPayment } = await import("./client");
  const pay = (directCard?: boolean) =>
    createPayment({
      orderId: "o1", orderNumber: "C-1", storeId: "conezion", amountSen: 1000,
      paymentMethod: "card", redirectUrl: "https://x/r", notifyUrl: "https://x/n", directCard,
    });
  return { pay, direct: () => calls.filter((c) => c.url.endsWith("/online/checkout")) };
}

describe("createPayment: card", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("opens RM's card page when asked to", async () => {
    const t = await setup({ code: "SUCCESS", item: { url: CARD, checkoutId: "other", type: "URL" } });
    // Status is polled on the checkout from step 1, so that id must be kept.
    expect(await t.pay(true)).toEqual({ paymentUrl: CARD, checkoutId: "chk_1" });
    expect(t.direct()[0].body).toEqual({ checkoutId: "chk_1", type: "URL", method: "MASTERCARD_MY" });
  });

  it.each<[string, Reply]>([
    ["RM refuses cards", { code: "ERROR", error: { code: "CARD_MALAYSIA_NOT_ACTIVE" } }],
    ["RM returns no url", { code: "SUCCESS", item: {} }],
    ["RM times out", new Error("TimeoutError")],
  ])("falls back to the hosted page when %s", async (_name, reply) => {
    const t = await setup(reply);
    expect(await t.pay(true)).toEqual({ paymentUrl: HOSTED, checkoutId: "chk_1" });
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("keeps the hosted page for callers that don't ask (native apps, retry)", async () => {
    const t = await setup({ code: "SUCCESS", item: { url: CARD } });
    expect(await t.pay()).toEqual({ paymentUrl: HOSTED, checkoutId: "chk_1" });
    expect(t.direct()).toHaveLength(0);
  });
});
