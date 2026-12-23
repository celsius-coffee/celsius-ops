import { describe, expect, it } from "vitest";
import {
  CART_DEPOSIT_RM,
  CART_PAYMENT_TERMS,
  cartPaymentModeForEventDate,
  daysUntilCartEvent,
  CART_BRANDING_ADDON_RM,
  CART_MAX_DISCOUNT_RM,
  clampCartDiscountRm,
  expectedCartCheckout,
  formatCartQuote,
  missingCartBookingFields,
  mytYmd,
  parseCartEventDate,
  planCartPayment,
  quoteCartBooking,
  cartDrinksFromNotes,
  cartOatMilkCupsFromNotes,
  withCartMenuNotes,
  rmToSen,
  recommendCartPackageCups,
  sevenOzRate,
  thirteenOzRate,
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
    expect(sevenOzRate(400)).toBe(5.9);
    expect(sevenOzRate(500)).toBe(5.9);
  });

  it("uses the 13 oz cup tiers", () => {
    expect(thirteenOzRate(100)).toBe(10.9);
    expect(thirteenOzRate(150)).toBe(10.9);
    expect(thirteenOzRate(199)).toBe(10.9);
    expect(thirteenOzRate(200)).toBe(9.9);
    expect(thirteenOzRate(250)).toBe(9.9);
    expect(thirteenOzRate(299)).toBe(9.9);
    expect(thirteenOzRate(300)).toBe(8.9);
    expect(thirteenOzRate(400)).toBe(8.9);
    expect(thirteenOzRate(500)).toBe(8.9);
  });

  it("keeps the staffing band at 100, 200, or 300 without setting the billed quantity", () => {
    expect(recommendCartPackageCups(80)).toBe(100);
    expect(recommendCartPackageCups(100)).toBe(100);
    expect(recommendCartPackageCups(101)).toBe(200);
    expect(recommendCartPackageCups(180)).toBe(200);
    expect(recommendCartPackageCups(200)).toBe(200);
    expect(recommendCartPackageCups(201)).toBe(300);
    expect(recommendCartPackageCups(400)).toBe(300);
    expect(recommendCartPackageCups(500)).toBe(300);
  });

  it("prices 13 oz at the exact cup count plus the RM 300 event charge", () => {
    const q = quoteCartBooking("13oz", 150);
    expect(q.cups).toBe(150);
    expect(q.minimumPackageApplied).toBe(false);
    expect(q.perCupRm).toBe(10.9);
    expect(q.drinksRm).toBe(1635);
    expect(q.eventChargeRm).toBe(300);
    expect(q.totalRm).toBe(1935);
  });

  it("quotes counts under 100 cups as the 100-cup minimum package", () => {
    const q = quoteCartBooking("13oz", 80);
    expect(q.requestedCups).toBe(80);
    expect(q.cups).toBe(100);
    expect(q.minimumPackageApplied).toBe(true);
    expect(q.perCupRm).toBe(10.9);
    expect(q.drinksRm).toBe(1090);
    expect(q.totalRm).toBe(1390);
    expect(formatCartQuote(q)).toContain("Minimum package is 100 cups.");
  });

  it("prices 150, 250, 400, and 500 cups at the applicable per-cup rate", () => {
    const mid = quoteCartBooking("7oz", 150);
    expect(mid.cups).toBe(150);
    expect(mid.perCupRm).toBe(7.9);
    expect(mid.totalRm).toBe(1485);

    const quarter = quoteCartBooking("7oz", 250);
    expect(quarter.cups).toBe(250);
    expect(quarter.perCupRm).toBe(6.9);
    expect(quarter.totalRm).toBe(2025);

    const four = quoteCartBooking("7oz", 400);
    expect(four.cups).toBe(400);
    expect(four.perCupRm).toBe(5.9);
    expect(four.drinksRm).toBe(2360);
    expect(four.totalRm).toBe(2660);

    const five = quoteCartBooking("7oz", 500);
    expect(five.cups).toBe(500);
    expect(five.perCupRm).toBe(5.9);
    expect(five.totalRm).toBe(3250);
    expect(formatCartQuote(five)).not.toContain("300 cups");

    const thirteenMid = quoteCartBooking("13oz", 150);
    expect(thirteenMid.perCupRm).toBe(10.9);
    expect(thirteenMid.totalRm).toBe(1935);

    const thirteenQuarter = quoteCartBooking("13oz", 250);
    expect(thirteenQuarter.cups).toBe(250);
    expect(thirteenQuarter.perCupRm).toBe(9.9);
    expect(thirteenQuarter.drinksRm).toBe(2475);
    expect(thirteenQuarter.totalRm).toBe(2775);

    const thirteenFour = quoteCartBooking("13oz", 400);
    expect(thirteenFour.cups).toBe(400);
    expect(thirteenFour.perCupRm).toBe(8.9);
    expect(thirteenFour.drinksRm).toBe(3560);
    expect(thirteenFour.totalRm).toBe(3860);

    const thirteenFive = quoteCartBooking("13oz", 500);
    expect(thirteenFive.cups).toBe(500);
    expect(thirteenFive.perCupRm).toBe(8.9);
    expect(thirteenFive.totalRm).toBe(4750);
  });

  it("adds the optional RM 300 custom branding add-on to the listed total", () => {
    expect(CART_BRANDING_ADDON_RM).toBe(300);
    const plain = quoteCartBooking("7oz", 100);
    const branded = quoteCartBooking("7oz", 100, true);
    expect(plain.brandingRm).toBe(0);
    expect(plain.totalRm).toBe(1090);
    expect(branded.brandingRm).toBe(300);
    expect(branded.totalRm).toBe(1390);
    const plan = planCartPayment("7oz", 100, "2026-12-22", NOW_MYT_DEC20, 0, true);
    expect(plan.listedTotalRm).toBe(1390);
    expect(plan.amountDueNowRm).toBe(1390);
    const checkout = expectedCartCheckout({
      cupSize: "7oz",
      cups: 100,
      eventDate: "2026-12-22",
      paymentMode: "full_payment",
      branding: true,
      unitAmountSen: 139000,
      now: NOW_MYT_DEC20,
    });
    expect(checkout.plan.totalRm).toBe(1390);
    expect(checkout.unitAmountSen).toBe(139000);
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

  it("resolves month and day without a year to the next upcoming MYT date", () => {
    expect(parseCartEventDate("13 Jan", NOW_MYT_DEC20)).toBe("2027-01-13");
    expect(parseCartEventDate("13 January", NOW_MYT_DEC20)).toBe("2027-01-13");
    expect(parseCartEventDate("Jan 13", NOW_MYT_DEC20)).toBe("2027-01-13");
    expect(parseCartEventDate("27 Dec", NOW_MYT_DEC20)).toBe("2026-12-27");
    expect(parseCartEventDate("13 Dec", NOW_MYT_DEC20)).toBe("2027-12-13");
    expect(parseCartEventDate("13/1", NOW_MYT_DEC20)).toBe("2027-01-13");
    expect(parseCartEventDate("13 Jan 2026", NOW_MYT_DEC20)).toBe("2026-01-13");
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

  it("treats an event today as full payment upfront and applies the 100-cup minimum", () => {
    const plan = planCartPayment("13oz", 50, "2026-12-20", NOW_MYT_DEC20);
    expect(plan.mode).toBe("full_payment");
    expect(plan.quote.cups).toBe(100);
    expect(plan.quote.minimumPackageApplied).toBe(true);
    expect(plan.quote.perCupRm).toBe(10.9);
    expect(plan.totalRm).toBe(1390);
    expect(plan.unitAmountSen).toBe(139000);
    expect(formatCartQuote(plan.quote, plan)).toContain("Minimum package is 100 cups.");
  });
});

describe("closing discount cap", () => {
  it("never lets a requested discount exceed RM 100", () => {
    expect(CART_MAX_DISCOUNT_RM).toBe(100);
    expect(clampCartDiscountRm(40)).toBe(40);
    expect(clampCartDiscountRm(100)).toBe(100);
    expect(clampCartDiscountRm(150)).toBe(100);
    expect(clampCartDiscountRm(999)).toBe(100);
    expect(clampCartDiscountRm(-20)).toBe(0);
  });

  it("applies at most RM 100 off the listed total and checkout amount", () => {
    const plan = planCartPayment("7oz", 100, "2026-12-22", NOW_MYT_DEC20, 150);
    expect(plan.listedTotalRm).toBe(1090);
    expect(plan.discountRm).toBe(100);
    expect(plan.totalRm).toBe(990);
    expect(plan.amountDueNowRm).toBe(990);
    expect(plan.unitAmountSen).toBe(99000);

    const checkout = expectedCartCheckout({
      cupSize: "7oz",
      cups: 100,
      eventDate: "2026-12-22",
      paymentMode: "full_payment",
      discountRm: 100,
      unitAmountSen: 99000,
      now: NOW_MYT_DEC20,
    });
    expect(checkout.plan.totalRm).toBe(990);
    expect(checkout.unitAmountSen).toBe(99000);
  });

  it("rejects a checkout discount above the RM 100 server cap", () => {
    expect(() =>
      expectedCartCheckout({
        cupSize: "7oz",
        cups: 100,
        eventDate: "2026-12-22",
        paymentMode: "full_payment",
        discountRm: 150,
        unitAmountSen: 94000,
        now: NOW_MYT_DEC20,
      }),
    ).toThrow(/RM 100/);
  });

  it("keeps the RM 100 deposit and reduces only the remaining balance", () => {
    const plan = planCartPayment("7oz", 200, "2026-12-27", NOW_MYT_DEC20, 100);
    expect(plan.listedTotalRm).toBe(1680);
    expect(plan.totalRm).toBe(1580);
    expect(plan.amountDueNowRm).toBe(100);
    expect(plan.remainingBalanceRm).toBe(1480);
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

  it("charges 13 oz checkout from the locked cup tiers", () => {
    const under = expectedCartCheckout({
      cupSize: "13oz",
      cups: 150,
      eventDate: "2026-12-22",
      paymentMode: "full_payment",
      unitAmountSen: 193500,
      now: NOW_MYT_DEC20,
    });
    expect(under.plan.quote.perCupRm).toBe(10.9);
    expect(under.plan.totalRm).toBe(1935);
    expect(under.unitAmountSen).toBe(193500);

    const mid = expectedCartCheckout({
      cupSize: "13oz",
      cups: 250,
      eventDate: "2026-12-22",
      paymentMode: "full_payment",
      unitAmountSen: 277500,
      now: NOW_MYT_DEC20,
    });
    expect(mid.plan.quote.perCupRm).toBe(9.9);
    expect(mid.plan.totalRm).toBe(2775);
    expect(mid.unitAmountSen).toBe(277500);

    const top = expectedCartCheckout({
      cupSize: "13oz",
      cups: 300,
      eventDate: "2026-12-27",
      paymentMode: "deposit",
      unitAmountSen: 10000,
      now: NOW_MYT_DEC20,
    });
    expect(top.plan.quote.perCupRm).toBe(8.9);
    expect(top.plan.totalRm).toBe(2970);
    expect(top.plan.remainingBalanceRm).toBe(2870);
    expect(top.unitAmountSen).toBe(10000);

    expect(() =>
      expectedCartCheckout({
        cupSize: "13oz",
        cups: 250,
        eventDate: "2026-12-22",
        paymentMode: "full_payment",
        unitAmountSen: 295000,
        now: NOW_MYT_DEC20,
      }),
    ).toThrow(/277500 sen/);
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

describe("oat milk at RM 1 per oat milk cup", () => {
  it("adds only the oat milk cups to the total and leaves the deposit at RM 100", () => {
    const plan = planCartPayment("7oz", 200, "2026-12-27", NOW_MYT_DEC20, 0, false, 50);
    expect(plan.quote.oatMilkRm).toBe(50);
    expect(plan.totalRm).toBe(1730);
    expect(plan.amountDueNowRm).toBe(100);
    expect(plan.remainingBalanceRm).toBe(1630);
    expect(formatCartQuote(plan.quote, plan)).toContain("Oat milk, 50 cups at RM 1.00/cup = RM 50.00");
  });

  it("charges it in full payment and in the balance checkout", () => {
    const base = { cupSize: "7oz" as const, cups: 200, oatMilkCups: 50, now: NOW_MYT_DEC20 };
    expect(expectedCartCheckout({ ...base, eventDate: "2026-12-22" }).unitAmountSen).toBe(173000);
    const balance = { ...base, eventDate: "2026-12-27", kind: "balance" as const, amountPaidRm: 100 };
    expect(expectedCartCheckout({ ...balance, totalRm: 1730 }).unitAmountSen).toBe(163000);
    expect(() => expectedCartCheckout({ ...balance, oatMilkCups: 0, totalRm: 1730 })).toThrow(/locked pricing/);
  });

  it("keeps the menu in the notes without losing the event or branding", () => {
    const notes = withCartMenuNotes("Custom cart and cup branding. Event: Nikah.", { drinks: ["Latte", "Matcha"], oatMilkCups: 50 });
    expect(notes).toBe("Custom cart and cup branding. Event: Nikah. Drinks: Latte, Matcha. Oat milk: 50 cups.");
    expect(cartDrinksFromNotes(notes)).toEqual(["Latte", "Matcha"]);
    expect(cartOatMilkCupsFromNotes(notes)).toBe(50);
    expect(withCartMenuNotes(notes, { oatMilkCups: 0 })).toBe("Custom cart and cup branding. Event: Nikah. Drinks: Latte, Matcha.");
    expect(withCartMenuNotes(notes, { drinks: [] })).toContain("Drinks: to be confirmed. Oat milk: 50 cups.");
    expect(withCartMenuNotes("none", {})).toBe("none");
  });
});
