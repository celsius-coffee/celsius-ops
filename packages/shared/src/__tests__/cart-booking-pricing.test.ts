import { describe, expect, it } from "vitest";
import {
  CART_DEPOSIT_RM,
  CART_PAYMENT_TERMS,
  cartPaymentModeForEventDate,
  daysUntilCartEvent,
  expectedCartCheckout,
  formatCartQuote,
  missingCartBookingFields,
  mytYmd,
  parseCartEventDate,
  planCartPayment,
  quoteCartBooking,
  rmToSen,
  sevenOzRate,
} from "../cart-booking-pricing";

/** 2026-12-20 10:00 MYT = 2026-12-20 02:00 UTC */
const NOW_MYT_DEC20 = new Date("2026-12-20T02:00:00.000Z");
/** 2026-12-20 00:30 MYT = 2026-12-19 16:30 UTC — still 20 Dec in Malaysia */
const LATE_UTC_STILL_DEC20_MYT = new Date("2026-12-19T16:30:00.000Z");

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

describe("cart payment mode by event date in MYT", () => {
  it("reads the Malaysia calendar date, not UTC", () => {
    expect(mytYmd(LATE_UTC_STILL_DEC20_MYT)).toBe("2026-12-20");
    expect(mytYmd(NOW_MYT_DEC20)).toBe("2026-12-20");
  });

  it("parses common Malaysian date formats", () => {
    expect(parseCartEventDate("2026-12-27")).toBe("2026-12-27");
    expect(parseCartEventDate("27/12/2026")).toBe("2026-12-27");
    expect(parseCartEventDate("27 Dec 2026")).toBe("2026-12-27");
    expect(parseCartEventDate("27 December 2026")).toBe("2026-12-27");
    expect(parseCartEventDate("next Saturday")).toBeNull();
  });

  it("charges the RM 100 deposit when the event is 7 or more days away", () => {
    expect(daysUntilCartEvent("2026-12-27", NOW_MYT_DEC20)).toBe(7);
    expect(cartPaymentModeForEventDate("2026-12-27", NOW_MYT_DEC20)).toBe("deposit");
    const plan = planCartPayment("7oz", 100, "2026-12-27", NOW_MYT_DEC20);
    expect(plan.mode).toBe("deposit");
    expect(plan.amountDueNowRm).toBe(100);
    expect(plan.totalRm).toBe(1090);
    expect(plan.remainingBalanceRm).toBe(990);
    expect(plan.unitAmountSen).toBe(10000);
    expect(formatCartQuote(plan.quote, plan)).toContain("due 1 week (7 days) before the event");
    expect(formatCartQuote(plan.quote, plan)).toContain(CART_PAYMENT_TERMS);
  });

  it("requires full payment when the event is fewer than 7 days away", () => {
    expect(daysUntilCartEvent("2026-12-26", NOW_MYT_DEC20)).toBe(6);
    expect(cartPaymentModeForEventDate("2026-12-26", NOW_MYT_DEC20)).toBe("full_payment");
    const plan = planCartPayment("7oz", 100, "26/12/2026", NOW_MYT_DEC20);
    expect(plan.mode).toBe("full_payment");
    expect(plan.amountDueNowRm).toBe(1090);
    expect(plan.remainingBalanceRm).toBe(0);
    expect(plan.unitAmountSen).toBe(109000);
    expect(formatCartQuote(plan.quote, plan)).toContain("full payment is required upfront");
  });

  it("treats an event today as full payment upfront", () => {
    const plan = planCartPayment("13oz", 50, "2026-12-20", NOW_MYT_DEC20);
    expect(plan.mode).toBe("full_payment");
    expect(plan.totalRm).toBe(890);
    expect(plan.unitAmountSen).toBe(89000);
  });
});

describe("checkout amount verification", () => {
  it("recalculates from locked pricing and rejects a mismatched client amount", () => {
    const ok = expectedCartCheckout({
      cupSize: "7oz",
      cups: 200,
      eventDate: "2026-12-27",
      paymentMode: "deposit",
      unitAmountSen: 10000,
      now: NOW_MYT_DEC20,
    });
    expect(ok.paymentMode).toBe("deposit");
    expect(ok.unitAmountSen).toBe(10000);
    expect(ok.plan.totalRm).toBe(1680);

    expect(() =>
      expectedCartCheckout({
        cupSize: "7oz",
        cups: 200,
        eventDate: "2026-12-27",
        paymentMode: "deposit",
        unitAmountSen: 1,
        now: NOW_MYT_DEC20,
      }),
    ).toThrow(/10000 sen/);
  });

  it("rejects deposit mode when the event is within 7 days", () => {
    expect(() =>
      expectedCartCheckout({
        cupSize: "13oz",
        cups: 80,
        eventDate: "2026-12-22",
        paymentMode: "deposit",
        unitAmountSen: 10000,
        now: NOW_MYT_DEC20,
      }),
    ).toThrow(/full_payment/);
  });

  it("computes the remaining balance in sen and ignores an arbitrary client total", () => {
    const balance = expectedCartCheckout({
      cupSize: "7oz",
      cups: 100,
      eventDate: "2026-12-27",
      kind: "balance",
      amountPaidRm: 100,
      unitAmountSen: rmToSen(990),
      now: NOW_MYT_DEC20,
    });
    expect(balance.paymentMode).toBe("balance");
    expect(balance.unitAmountSen).toBe(99000);
  });
});

describe("complete event details", () => {
  it("lists every field required before quoting or invoicing", () => {
    expect(missingCartBookingFields({})).toEqual([
      "customer name",
      "event date",
      "event time/duration",
      "full venue address",
      "cup size (7 oz / 13 oz)",
      "cup quantity/package tier",
      "menu/setup notes (or 'none')",
    ]);
    expect(
      missingCartBookingFields({
        customerName: "Aina",
        eventDate: "2026-12-27",
        eventTime: "2pm-5pm",
        location: "Dewan Serbaguna, Shah Alam, Selangor",
        cupSize: "7oz",
        cups: 100,
        packageNotes: "none",
      }),
    ).toEqual([]);
  });
});
