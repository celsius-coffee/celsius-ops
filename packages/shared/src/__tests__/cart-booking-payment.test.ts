import { describe, expect, it } from "vitest";
import {
  confirmCartPaymentState,
  isCartBalanceReminderDue,
  selectCartBalanceReminders,
} from "../cart-booking-payment";

const NOW = new Date("2026-12-20T02:00:00.000Z"); // 20 Dec 2026 MYT

describe("Stripe webhook handling for cart payments", () => {
  const booking = {
    id: "b1",
    status: "awaiting_deposit",
    paymentType: "deposit",
    totalRm: 1090,
    depositRm: 100,
    amountPaidRm: 0,
    eventDate: "2026-12-27",
  };

  it("marks a verified RM 100 deposit as paid with a remaining balance", () => {
    const result = confirmCartPaymentState({
      booking,
      paymentType: "deposit",
      amountSen: 10000,
      sessionPaid: true,
    });
    expect(result).toMatchObject({
      ok: true,
      nextStatus: "paid",
      amountPaidRm: 100,
      remainingBalanceRm: 990,
      paidInFull: false,
    });
  });

  it("marks a verified full upfront payment as PAID_IN_FULL", () => {
    const result = confirmCartPaymentState({
      booking: { ...booking, status: "awaiting_full_payment", paymentType: "full_payment", totalRm: 1090 },
      paymentType: "full_payment",
      amountSen: 109000,
      sessionPaid: true,
    });
    expect(result).toMatchObject({
      ok: true,
      nextStatus: "PAID_IN_FULL",
      amountPaidRm: 1090,
      remainingBalanceRm: 0,
      paidInFull: true,
    });
  });

  it("marks a verified remaining-balance payment as PAID_IN_FULL", () => {
    const result = confirmCartPaymentState({
      booking: {
        ...booking,
        status: "paid",
        amountPaidRm: 100,
        paidAt: "2026-12-01T00:00:00.000Z",
      },
      paymentType: "balance",
      amountSen: 99000,
      sessionPaid: true,
    });
    expect(result).toMatchObject({
      ok: true,
      nextStatus: "PAID_IN_FULL",
      paidInFull: true,
    });
  });

  it("rejects unpaid sessions and mismatched amounts", () => {
    expect(
      confirmCartPaymentState({
        booking,
        paymentType: "deposit",
        amountSen: 10000,
        sessionPaid: false,
      }).ok,
    ).toBe(false);
    expect(
      confirmCartPaymentState({
        booking,
        paymentType: "deposit",
        amountSen: 5000,
        sessionPaid: true,
      }).ok,
    ).toBe(false);
  });

  it("is idempotent once the booking is already settled", () => {
    const paid = confirmCartPaymentState({
      booking: { ...booking, status: "paid", paidAt: "2026-12-01T00:00:00.000Z", amountPaidRm: 100 },
      paymentType: "deposit",
      amountSen: 10000,
      sessionPaid: true,
    });
    expect(paid).toMatchObject({ ok: true, alreadySettled: true, nextStatus: "paid" });

    const full = confirmCartPaymentState({
      booking: { ...booking, status: "PAID_IN_FULL", totalRm: 1090 },
      paymentType: "balance",
      amountSen: 99000,
      sessionPaid: true,
    });
    expect(full).toMatchObject({ ok: true, alreadySettled: true, nextStatus: "PAID_IN_FULL" });
  });
});

describe("balance reminder cron selection", () => {
  const depositPaid = {
    id: "due",
    status: "paid",
    paymentType: "deposit",
    eventDate: "2026-12-27",
    totalRm: 1090,
    depositRm: 100,
    amountPaidRm: 100,
    balanceReminderSentAt: null,
    balancePaidAt: null,
  };

  it("selects deposit-paid bookings whose event is 7 days away in MYT", () => {
    expect(isCartBalanceReminderDue(depositPaid, NOW)).toBe(true);
    expect(selectCartBalanceReminders([depositPaid], NOW).map((b) => b.id)).toEqual(["due"]);
  });

  it("does not select events more than 7 days away, full-payment bookings, or unpaid deposits", () => {
    expect(isCartBalanceReminderDue({ ...depositPaid, eventDate: "2026-12-28" }, NOW)).toBe(false);
    expect(
      isCartBalanceReminderDue({ ...depositPaid, paymentType: "full_payment", status: "PAID_IN_FULL" }, NOW),
    ).toBe(false);
    expect(isCartBalanceReminderDue({ ...depositPaid, status: "awaiting_deposit", amountPaidRm: 0 }, NOW)).toBe(
      false,
    );
  });

  it("is idempotent once the reminder was sent or the balance is paid", () => {
    expect(
      isCartBalanceReminderDue({ ...depositPaid, balanceReminderSentAt: "2026-12-20T01:00:00.000Z" }, NOW),
    ).toBe(false);
    expect(isCartBalanceReminderDue({ ...depositPaid, status: "PAID_IN_FULL", balancePaidAt: NOW }, NOW)).toBe(
      false,
    );
  });

  it("still selects a missed reminder when the event is fewer than 7 days away", () => {
    expect(isCartBalanceReminderDue({ ...depositPaid, eventDate: "2026-12-24" }, NOW)).toBe(true);
  });
});
