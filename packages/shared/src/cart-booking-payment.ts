/**
 * Pure payment-state helpers for coffee-cart Stripe Checkout.
 * Used by the order webhook, checkout verification, and the balance-reminder cron.
 */
import {
  CART_DEPOSIT_RM,
  daysUntilCartEvent,
  remainingCartBalanceRm,
  rmToSen,
  type CartCheckoutKind,
} from "./cart-booking-pricing";

export const CART_STATUS_QUOTED = "quoted";
export const CART_STATUS_AWAITING_DEPOSIT = "awaiting_deposit";
export const CART_STATUS_AWAITING_FULL = "awaiting_full_payment";
export const CART_STATUS_AWAITING_BALANCE = "awaiting_balance";
export const CART_STATUS_DEPOSIT_PAID = "paid";
export const CART_STATUS_PAID_IN_FULL = "PAID_IN_FULL";
export const CART_STATUS_CANCELLED = "cancelled";

export interface CartPaymentBookingState {
  id: string;
  status: string;
  paymentType?: string | null;
  totalRm?: number | string | null;
  depositRm?: number | string | null;
  amountPaidRm?: number | string | null;
  amountDueNowRm?: number | string | null;
  eventDate?: string | null;
  balanceReminderSentAt?: string | Date | null;
  paidAt?: string | Date | null;
  balancePaidAt?: string | Date | null;
}

export interface CartPaymentConfirmationInput {
  booking: CartPaymentBookingState;
  paymentType: CartCheckoutKind;
  amountSen: number;
  sessionPaid: boolean;
}

export type CartPaymentConfirmationResult =
  | {
      ok: true;
      alreadySettled: boolean;
      nextStatus: string;
      amountPaidRm: number;
      remainingBalanceRm: number;
      paidInFull: boolean;
    }
  | { ok: false; reason: string };

function num(value: number | string | null | undefined, fallback = 0): number {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function cartAmountPaidRm(booking: CartPaymentBookingState): number {
  if (booking.amountPaidRm != null && booking.amountPaidRm !== "") {
    return num(booking.amountPaidRm);
  }
  if (booking.status === CART_STATUS_PAID_IN_FULL) return num(booking.totalRm);
  if (booking.status === CART_STATUS_DEPOSIT_PAID || booking.paidAt) {
    return num(booking.depositRm, CART_DEPOSIT_RM);
  }
  return 0;
}

export function expectedCartPaymentSen(
  booking: CartPaymentBookingState,
  paymentType: CartCheckoutKind,
): number {
  const total = num(booking.totalRm);
  if (paymentType === "deposit") return rmToSen(CART_DEPOSIT_RM);
  if (paymentType === "full_payment") return rmToSen(total);
  const paid = cartAmountPaidRm(booking) || CART_DEPOSIT_RM;
  return rmToSen(remainingCartBalanceRm(total, paid));
}

export function confirmCartPaymentState(
  input: CartPaymentConfirmationInput,
): CartPaymentConfirmationResult {
  if (!input.sessionPaid) return { ok: false, reason: "Checkout session is not paid." };

  const booking = input.booking;
  const total = num(booking.totalRm);
  if (total <= 0) return { ok: false, reason: "Booking total is missing." };

  if (booking.status === CART_STATUS_PAID_IN_FULL) {
    return {
      ok: true,
      alreadySettled: true,
      nextStatus: CART_STATUS_PAID_IN_FULL,
      amountPaidRm: total,
      remainingBalanceRm: 0,
      paidInFull: true,
    };
  }

  if (
    input.paymentType === "deposit" &&
    (booking.status === CART_STATUS_DEPOSIT_PAID || booking.paidAt)
  ) {
    const paid = cartAmountPaidRm(booking) || CART_DEPOSIT_RM;
    return {
      ok: true,
      alreadySettled: true,
      nextStatus: CART_STATUS_DEPOSIT_PAID,
      amountPaidRm: paid,
      remainingBalanceRm: remainingCartBalanceRm(total, paid),
      paidInFull: false,
    };
  }

  const expected = expectedCartPaymentSen(booking, input.paymentType);
  if (input.amountSen !== expected) {
    return {
      ok: false,
      reason: `Paid amount ${input.amountSen} sen does not match expected ${expected} sen.`,
    };
  }

  if (input.paymentType === "deposit") {
    const paid = CART_DEPOSIT_RM;
    return {
      ok: true,
      alreadySettled: false,
      nextStatus: CART_STATUS_DEPOSIT_PAID,
      amountPaidRm: paid,
      remainingBalanceRm: remainingCartBalanceRm(total, paid),
      paidInFull: false,
    };
  }

  return {
    ok: true,
    alreadySettled: false,
    nextStatus: CART_STATUS_PAID_IN_FULL,
    amountPaidRm: total,
    remainingBalanceRm: 0,
    paidInFull: true,
  };
}

export interface CartBalanceReminderCandidate {
  id: string;
  status: string;
  paymentType?: string | null;
  eventDate?: string | null;
  totalRm?: number | string | null;
  depositRm?: number | string | null;
  amountPaidRm?: number | string | null;
  balanceReminderSentAt?: string | Date | null;
  balancePaidAt?: string | Date | null;
}

/**
 * Deposit-paid bookings whose remaining balance is unpaid and whose event is
 * 7 days away in MYT. Also includes 0-6 days if the reminder was never sent,
 * so a missed cron day does not skip the customer.
 */
export function selectCartBalanceReminders<T extends CartBalanceReminderCandidate>(
  bookings: T[],
  now: Date = new Date(),
): T[] {
  return bookings.filter((booking) => isCartBalanceReminderDue(booking, now));
}

export function isCartBalanceReminderDue(
  booking: CartBalanceReminderCandidate,
  now: Date = new Date(),
): boolean {
  if (booking.status === CART_STATUS_PAID_IN_FULL || booking.status === CART_STATUS_CANCELLED) {
    return false;
  }
  if (booking.balancePaidAt) return false;
  if (booking.balanceReminderSentAt) return false;
  if (booking.status !== CART_STATUS_DEPOSIT_PAID && booking.status !== CART_STATUS_AWAITING_BALANCE) {
    return false;
  }
  const paymentType = booking.paymentType ?? "deposit";
  if (paymentType === "full_payment") return false;

  const total = num(booking.totalRm);
  const paid = cartAmountPaidRm(booking);
  if (total <= 0 || remainingCartBalanceRm(total, paid) <= 0) return false;

  if (!booking.eventDate) return false;
  const days = daysUntilCartEvent(booking.eventDate, now);
  if (days == null) return false;
  return days >= 0 && days <= 7;
}

/** FPX and other delayed methods can complete the session before funds settle. */
export function isCartCheckoutSessionPaid(session: { payment_status?: string | null }): boolean {
  return session.payment_status === "paid";
}

export function cartCheckoutKindFromMetadata(
  metadata: Record<string, string> | null | undefined,
): CartCheckoutKind {
  const raw = metadata?.paymentType || metadata?.paymentMode;
  if (raw === "full_payment" || raw === "balance" || raw === "deposit") return raw;
  return "deposit";
}
