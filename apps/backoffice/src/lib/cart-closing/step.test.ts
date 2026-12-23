import { describe, expect, it } from "vitest";
import { cartClosingStep } from "./step";

describe("cart closing step", () => {
  it("moves through greeting, form, quote, terms, and paid", () => {
    expect(cartClosingStep({ collected: {} })).toBe("greeting");
    expect(cartClosingStep({ collected: { firstReplySent: true } })).toBe("form");
    expect(cartClosingStep({ collected: { firstReplySent: true, quoteSent: true } })).toBe("quote_sent");
    expect(
      cartClosingStep({ collected: { firstReplySent: true, quoteSent: true, termsSent: true } }),
    ).toBe("terms_sent");
    expect(cartClosingStep({ collected: { termsSent: true }, bookingStatus: "paid" })).toBe("deposit_paid");
    expect(cartClosingStep({ collected: { termsSent: true }, bookingStatus: "awaiting_balance" })).toBe(
      "deposit_paid",
    );
  });
});
