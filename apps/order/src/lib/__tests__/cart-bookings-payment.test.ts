import { describe, expect, it } from "vitest";
import {
  CART_DEPOSIT_RM,
  CART_VENUE_PENDING,
  cartVenueIsPending,
  confirmCartPaymentState,
  isCartCheckoutSessionPaid,
  expectedCartCheckout,
  rmToSen,
} from "@celsius/shared";

const NOW = new Date("2026-12-20T02:00:00.000Z");

describe("cart booking Stripe deposit", () => {
  it("charges a flat RM 100 in sen when the event is 7+ days away", () => {
    expect(CART_DEPOSIT_RM * 100).toBe(10000);
    const checkout = expectedCartCheckout({
      cupSize: "7oz",
      cups: 100,
      eventDate: "2026-12-27",
      paymentMode: "deposit",
      unitAmountSen: 10000,
      now: NOW,
    });
    expect(checkout.unitAmountSen).toBe(10000);
  });

  it("charges 13 oz from the locked cup tiers", () => {
    const checkout = expectedCartCheckout({
      cupSize: "13oz",
      cups: 250,
      eventDate: "2026-12-22",
      paymentMode: "full_payment",
      unitAmountSen: rmToSen(2775),
      now: NOW,
    });
    expect(checkout.plan.quote.perCupRm).toBe(9.9);
    expect(checkout.unitAmountSen).toBe(277500);
  });

  it("charges the full package total in sen when the event is within 7 days", () => {
    const checkout = expectedCartCheckout({
      cupSize: "7oz",
      cups: 100,
      eventDate: "2026-12-22",
      paymentMode: "full_payment",
      unitAmountSen: rmToSen(1090),
      now: NOW,
    });
    expect(checkout.paymentMode).toBe("full_payment");
    expect(checkout.unitAmountSen).toBe(109000);
  });

  it("does not treat unpaid checkout sessions as confirmed", () => {
    expect(isCartCheckoutSessionPaid({ payment_status: "unpaid" })).toBe(false);
    expect(
      isCartCheckoutSessionPaid({ payment_status: "unpaid" } as { payment_status: string }),
    ).toBe(false);
    const delayed = { payment_status: "unpaid", status: "complete" };
    expect(isCartCheckoutSessionPaid(delayed)).toBe(false);
    expect(delayed.status).toBe("complete");
    expect(isCartCheckoutSessionPaid({ payment_status: "paid" })).toBe(true);
  });

  it("confirms deposit and balance webhook amounts from locked pricing", () => {
    const deposit = confirmCartPaymentState({
      booking: { id: "b1", status: "awaiting_deposit", totalRm: 1090, paymentType: "deposit" },
      paymentType: "deposit",
      amountSen: 10000,
      sessionPaid: true,
    });
    expect(deposit).toMatchObject({ ok: true, nextStatus: "paid" });

    const balance = confirmCartPaymentState({
      booking: {
        id: "b1",
        status: "paid",
        totalRm: 1090,
        amountPaidRm: 100,
        paidAt: "2026-12-01T00:00:00.000Z",
        paymentType: "deposit",
      },
      paymentType: "balance",
      amountSen: 99000,
      sessionPaid: true,
    });
    expect(balance).toMatchObject({ ok: true, nextStatus: "PAID_IN_FULL" });
  });

  it("asks for a venue pin after payment when the booking still has no location", () => {
    expect(cartVenueIsPending(CART_VENUE_PENDING)).toBe(true);
    expect(cartVenueIsPending("")).toBe(true);
    expect(cartVenueIsPending("Setia Eco Glades, Cyberjaya")).toBe(false);
  });
});
