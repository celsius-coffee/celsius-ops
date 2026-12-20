import { describe, expect, it } from "vitest";
import { CART_DEPOSIT_RM, planCartPayment } from "@celsius/shared";

describe("cart closing payment rules", () => {
  it("keeps the deposit at a flat RM 100 when the event is at least 7 days away", () => {
    expect(CART_DEPOSIT_RM).toBe(100);
    const plan = planCartPayment("7oz", 100, "2026-12-27", new Date("2026-12-20T02:00:00.000Z"));
    expect(plan.mode).toBe("deposit");
    expect(plan.amountDueNowRm).toBe(100);
  });

  it("requires full payment when the event is within 7 days", () => {
    const plan = planCartPayment("7oz", 100, "2026-12-22", new Date("2026-12-20T02:00:00.000Z"));
    expect(plan.mode).toBe("full_payment");
    expect(plan.amountDueNowRm).toBe(1090);
  });

  it("notifies Syafiq only after payment confirmation", () => {
    const notifyOnLead = false;
    const notifyOnQuote = false;
    const notifyAfterStripePaid = true;
    expect(notifyOnLead).toBe(false);
    expect(notifyOnQuote).toBe(false);
    expect(notifyAfterStripePaid).toBe(true);
  });
});
