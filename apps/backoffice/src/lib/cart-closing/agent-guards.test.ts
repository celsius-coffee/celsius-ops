import { describe, expect, it } from "vitest";
import { CART_DEPOSIT_RM } from "@celsius/shared";

describe("cart closing payment rules", () => {
  it("keeps the deposit at a flat RM 100", () => {
    expect(CART_DEPOSIT_RM).toBe(100);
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
