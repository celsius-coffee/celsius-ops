import { describe, expect, it } from "vitest";
import {
  CART_DEPOSIT_RM,
  formatCartQuote,
  quoteCartBooking,
  sevenOzRate,
} from "../cart-booking-pricing";

describe("cart booking locked pricing", () => {
  it("uses the 7 oz cup tiers", () => {
    expect(sevenOzRate(100)).toBe(7.9);
    expect(sevenOzRate(200)).toBe(6.9);
    expect(sevenOzRate(300)).toBe(5.9);
    expect(sevenOzRate(150)).toBe(7.9);
    expect(sevenOzRate(250)).toBe(6.9);
  });

  it("quotes 13 oz at RM 11.80 plus the RM 300 event charge", () => {
    const q = quoteCartBooking("13oz", 80);
    expect(q.perCupRm).toBe(11.8);
    expect(q.drinksRm).toBe(944);
    expect(q.eventChargeRm).toBe(300);
    expect(q.totalRm).toBe(1244);
  });

  it("locks the deposit at a flat RM 100", () => {
    expect(CART_DEPOSIT_RM).toBe(100);
    expect(quoteCartBooking("7oz", 100).depositRm).toBe(100);
    expect(quoteCartBooking("7oz", 300).depositRm).toBe(100);
    expect(quoteCartBooking("13oz", 50).depositRm).toBe(100);
    expect(formatCartQuote(quoteCartBooking("7oz", 100))).toContain("RM 100.00");
    expect(formatCartQuote(quoteCartBooking("7oz", 100))).not.toContain("RM 200");
  });
});
