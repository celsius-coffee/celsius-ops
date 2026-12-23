import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reconcile = vi.hoisted(() => vi.fn());
vi.mock("@/lib/revenue-monster/reconcile", () => ({ reconcileRmOrder: reconcile }));
vi.mock("@/lib/revenue-monster/client", () => ({ validateWebhookSignature: () => true }));

import { NextRequest } from "next/server";
import { POST } from "./route";

const ORDER_UUID = "6f1c1c3e-8f5e-4a59-9f0b-2a4f0f6f7a11";
const post = (body: unknown) =>
  POST(new NextRequest("https://order.example/api/payments/webhook", { method: "POST", body: JSON.stringify(body) }));

describe("POST /api/payments/webhook", () => {
  let log: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    reconcile.mockReset().mockResolvedValue({ status: "preparing", source: "rm" });
    log = vi.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => log.mockRestore());

  it("settles the order named under data.order in RM's documented payload", async () => {
    const res = await post({
      eventType: "PAYMENT_WEB_ONLINE",
      data: {
        transactionId: "190301055133300427675601",
        referenceId: "1010014200000026201903016100904600",
        status: "SUCCESS",
        payee: { userId: "someone@example.com" },
        order: { id: "C-XOXP97-mjk0a2b3", additionalData: ORDER_UUID },
      },
    });
    expect(await res.json()).toEqual({ code: "SUCCESS" });
    expect(reconcile).toHaveBeenCalledWith({
      orderId: ORDER_UUID,
      transactionId: "190301055133300427675601",
      via: "webhook",
    });
  });

  it("records the callback without customer details", async () => {
    await post({ data: { status: "SUCCESS", payee: { userId: "someone@example.com" }, order: { additionalData: ORDER_UUID } } });
    const line = log.mock.calls.flat().join("\n");
    expect(line).toContain(`[rm webhook] order=${ORDER_UUID}`);
    expect(line).not.toContain("example.com");
  });

  it("records a callback it can't match, and still acknowledges it", async () => {
    const res = await post({ data: { referenceId: "1010014200000026201903016100904600" } });
    expect(await res.json()).toEqual({ code: "SUCCESS" });
    expect(reconcile).not.toHaveBeenCalled();
    expect(log.mock.calls.flat().join("\n")).toContain("matched_by=none");
  });
});
