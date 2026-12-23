import { describe, expect, it } from "vitest";
import { parseRmCallback, secondsSincePaid } from "./callback";

const ORDER_UUID = "6f1c1c3e-8f5e-4a59-9f0b-2a4f0f6f7a11";

/** The shape in RM's docs, with the values createPayment sends. */
function documented(order: Record<string, unknown> = {}) {
  return {
    eventType: "PAYMENT_WEB_ONLINE",
    data: {
      transactionId: "190301055133300427675601",
      referenceId: "1010014200000026201903016100904600",
      status: "SUCCESS",
      method: "FPX",
      transactionAt: "2026-12-23T07:19:50Z",
      payee: { userId: "someone@example.com" },
      order: { id: "C-XOXP97-mjk0a2b3", additionalData: ORDER_UUID, detail: "Pickup order", ...order },
    },
  };
}

describe("parseRmCallback", () => {
  it("finds our order under data.order, not in RM's own referenceId", () => {
    expect(parseRmCallback(documented())).toEqual({
      target: { orderId: ORDER_UUID },
      matchedBy: "order.additionalData",
      transactionId: "190301055133300427675601",
      status: "SUCCESS",
      method: "FPX",
      transactionAt: "2026-12-23T07:19:50Z",
    });
  });

  it("falls back to the order number, without the retry suffix", () => {
    expect(parseRmCallback(documented({ additionalData: undefined })).target).toEqual({ orderNumber: "C-XOXP97" });
    expect(parseRmCallback(documented({ additionalData: "", id: "C-0937" })).target).toEqual({ orderNumber: "C-0937" });
  });

  it("still reads the un-nested fields", () => {
    expect(parseRmCallback({ data: { additionalData: ORDER_UUID } }).target).toEqual({ orderId: ORDER_UUID });
    expect(parseRmCallback({ data: { referenceId: "C-4937-lvk0a2b3" } }).target).toEqual({ orderNumber: "C-4937" });
  });

  it("does not mistake RM's reference for an order", () => {
    const cb = parseRmCallback({ data: { referenceId: "1010014200000026201903016100904600" } });
    expect(cb.target).toBeNull();
    expect(cb.matchedBy).toBe("none");
  });

  it("survives junk", () => {
    for (const body of [null, undefined, 1, "x", [], {}, { data: null }, { data: { order: [] } }]) {
      expect(parseRmCallback(body).target).toBeNull();
    }
  });

  it("never returns customer details, and strips line breaks from what is logged", () => {
    const body = documented();
    body.data.status = "SUCCESS\n[fake] log line";
    const cb = parseRmCallback(body);
    expect(cb.status).toBe("SUCCESSfakelogline");
    expect(JSON.stringify(cb)).not.toContain("example.com");
  });
});

describe("secondsSincePaid", () => {
  it("measures from RM's paid time", () => {
    expect(secondsSincePaid("2026-12-23T07:19:50Z", Date.parse("2026-12-23T07:20:05Z"))).toBe(15);
  });
  it("is null when RM gave no usable time", () => {
    expect(secondsSincePaid(null)).toBeNull();
    expect(secondsSincePaid("soon")).toBeNull();
  });
});
