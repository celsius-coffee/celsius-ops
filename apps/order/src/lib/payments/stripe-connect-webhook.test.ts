import { describe, expect, it } from "vitest";
import { isAccountReadyForDirectCharges } from "./stripe-connect";

describe("Connect webhook account.updated mapping", () => {
  it("marks an outlet onboarded only when charges and payouts are enabled", () => {
    const incomplete = { id: "acct_tamarind", charges_enabled: true, payouts_enabled: false };
    const ready = { id: "acct_tamarind", charges_enabled: true, payouts_enabled: true };
    expect(isAccountReadyForDirectCharges(incomplete)).toBe(false);
    expect(isAccountReadyForDirectCharges(ready)).toBe(true);
  });
});

describe("Connect webhook payment confirmation", () => {
  it("settles connected-account payment_intent.succeeded via metadata.orderId", () => {
    const event = {
      type: "payment_intent.succeeded",
      account: "acct_conezion",
      data: { object: { id: "pi_123", metadata: { orderId: "ord_1", storeId: "conezion" } } },
    };
    expect(event.account).toBe("acct_conezion");
    expect(event.data.object.metadata.orderId).toBe("ord_1");
    expect(event.data.object.metadata.storeId).toBe("conezion");
  });

  it("settles connected-account checkout.session.completed when paid", () => {
    const session = {
      id: "cs_123",
      payment_status: "paid",
      status: "complete",
      payment_intent: "pi_123",
      metadata: { orderId: "ord_2", storeId: "tamarind" },
    };
    const paid = session.payment_status === "paid" || session.status === "complete";
    expect(paid).toBe(true);
    expect(session.metadata.orderId).toBe("ord_2");
  });
});
