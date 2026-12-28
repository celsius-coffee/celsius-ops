import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ value: null as Record<string, unknown> | null }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    appConfig: {
      findUnique: vi.fn(async () => (store.value ? { value: store.value } : null)),
      upsert: vi.fn(async ({ update }: { update: { value: Record<string, unknown> } }) => {
        store.value = update.value;
      }),
    },
  },
}));

import { CART_BOOKING_FLOW_JSON } from "@celsius/shared";
import { cartFormVersion, publishCartForm } from "./form-publish";

const OLD = { version: "7.3", screens: [] };

/** A small stand-in for Meta: one Flow with a live form. */
function meta(opts: { live?: unknown; reject?: boolean; status?: string; readError?: boolean } = {}) {
  const state = { status: opts.status ?? "PUBLISHED", form: opts.live ?? OLD, uploads: [] as unknown[] };
  const reply = (json: unknown, status = 200) => new Response(JSON.stringify(json), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "https://download.test/flow") return reply(state.form);
      if (opts.readError) return reply({ error: { code: 200, message: "No permission" } }, 403);
      if (url.endsWith("?fields=status")) return reply({ status: state.status });
      if (url.endsWith("/publish")) {
        state.status = "PUBLISHED";
        return reply({ success: true });
      }
      if (init?.method !== "POST") {
        return reply({ data: [{ asset_type: "FLOW_JSON", download_url: "https://download.test/flow" }] });
      }
      const form = JSON.parse(await ((init.body as FormData).get("file") as Blob).text());
      state.uploads.push(form);
      state.status = "DRAFT";
      state.form = form;
      const bad = opts.reject && form.screens.length > 0;
      return reply({ success: true, validation_errors: bad ? [{ error: "INVALID" }] : [] });
    }),
  );
  return state;
}

describe("publishing the cart form through the API", () => {
  beforeEach(() => {
    store.value = null;
    vi.stubEnv("WHATSAPP_CART_BOOKING_FLOW_ID", "flow-1");
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("publishes a new version once, then leaves later manual edits alone", async () => {
    const state = meta();
    expect((await publishCartForm()).outcome).toBe("published");
    expect(state).toMatchObject({ status: "PUBLISHED", form: CART_BOOKING_FLOW_JSON });
    state.form = OLD;
    expect((await publishCartForm()).outcome).toBe("done_before");
    expect(state.uploads).toHaveLength(1);
  });

  it("changes nothing when the form is already live, whatever the key order", async () => {
    const reversed = Object.fromEntries(Object.entries(CART_BOOKING_FLOW_JSON).reverse());
    expect(cartFormVersion(reversed)).toBe(cartFormVersion());
    const state = meta({ live: reversed });
    expect((await publishCartForm()).outcome).toBe("already_live");
    expect(state.uploads).toHaveLength(0);
  });

  it("puts the old form back when Meta rejects the new one, and does not retry", async () => {
    const state = meta({ reject: true });
    expect((await publishCartForm()).outcome).toBe("rejected_restored");
    expect(state).toMatchObject({ status: "PUBLISHED", form: OLD });
    expect((await publishCartForm()).outcome).toBe("done_before");
  });

  it("uploads nothing without permission or when the form is not published", async () => {
    let state = meta({ readError: true });
    expect(await publishCartForm()).toMatchObject({ outcome: "blocked", detail: expect.stringContaining("No permission") });
    state = meta({ status: "DRAFT" });
    expect((await publishCartForm()).outcome).toBe("blocked");
    expect(state.uploads).toHaveLength(0);
  });
});
