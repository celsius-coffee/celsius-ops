/**
 * Pure decision helpers for the payment / receiving safety rules. No database
 * access — the routes gather the facts and these functions decide, so the
 * thresholds and transitions are unit-testable and shared verbatim between
 * the invoice PATCH, the receivings POST and the Pay & Claim approval.
 */

/** Roles allowed to record a full payment, approve a claim, or receive ad-hoc. */
export const PAYER_ROLES = ["OWNER", "ADMIN", "MANAGER"] as const;

export function isPayerRole(role: string | null | undefined): boolean {
  return !!role && (PAYER_ROLES as readonly string[]).includes(role);
}

/**
 * Receipt-before-pay enforcement, from INVOICE_PAY_REQUIRE_RECEIPT.
 *   "warn"  (default) — pay, but flag NO_RECEIVING_AT_PAYMENT and return a warning.
 *   "block"           — 409 NO_RECEIVING unless body.payWithoutReceipt.
 * Defaults to warn because 50–96 % of POs at the outlets currently have no
 * Receiving row; a hard block on deploy day would stop nearly every payment.
 * Flip to "block" once receiving discipline has caught up.
 */
export type ReceiptRequirementMode = "warn" | "block";

export function receiptRequirementMode(raw: string | undefined | null): ReceiptRequirementMode {
  return raw?.trim().toLowerCase() === "block" ? "block" : "warn";
}

/**
 * Is there a real supplier invoice behind this bill? (Owner, 27 Dec 2026:
 * "payments need inv".) Returns why not, or null when payment may start.
 *
 * Our own numbers mark a bill still waiting for its invoice: GRNI- always, and
 * the older bare INV-1234 until someone fills in the due date from the paper.
 * A supplier may really number its bills INV-1234, so the due date is the way
 * through. Shapes such as INV-2026-0060 are suppliers' own and are left alone.
 * Staff claims are backed by the shop receipt and transfers have no supplier.
 */
export function missingInvoiceReason(input: {
  paymentType: string | null | undefined;
  invoiceNumber: string | null | undefined;
  dueDate: Date | string | null | undefined;
  photoCount: number;
}): "NO_DOCUMENT" | "NO_NUMBER" | null {
  if (input.paymentType === "STAFF_CLAIM" || input.paymentType === "INTERNAL_TRANSFER") return null;
  const number = (input.invoiceNumber ?? "").trim();
  if (!number || /^GRNI-/i.test(number)) return "NO_NUMBER";
  if (/^INV-\d{3,6}$/i.test(number) && !input.dueDate) return "NO_NUMBER";
  return input.photoCount > 0 ? null : "NO_DOCUMENT";
}

export function missingInvoiceMessage(reason: "NO_DOCUMENT" | "NO_NUMBER"): string {
  return reason === "NO_NUMBER"
    ? "The supplier's invoice is not in yet. Attach it, with its number and due date, before paying."
    : "No invoice file is attached. Attach the supplier's invoice before paying.";
}

/** Money has moved — the invoice's identity (number) and amount are locked. */
export const MONEY_MOVED_STATUSES = ["PAID", "PARTIALLY_PAID", "DEPOSIT_PAID"] as const;

export function moneyHasMoved(status: string | null | undefined): boolean {
  return !!status && (MONEY_MOVED_STATUSES as readonly string[]).includes(status);
}

/** Where a bill goes when a payment that was started is rejected. */
export function statusAfterCancelledPayment(bill: { amountPaid: unknown; depositPaidAt: Date | null }): "PENDING" | "DEPOSIT_PAID" | "PARTIALLY_PAID" {
  if (!(Number(bill.amountPaid ?? 0) > 0)) return "PENDING";
  return bill.depositPaidAt ? "DEPOSIT_PAID" : "PARTIALLY_PAID";
}

export type PaymentEffect = { status: "PAID" | "DEPOSIT_PAID" | "PARTIALLY_PAID"; amountPaid: number };

/**
 * What a payment of `payment` does to a bill. The bill is paid only when the
 * money covers what is still owed (within 50 sen); less than that is a deposit
 * or a part payment.
 */
export function paymentEffect(bill: { amount: number; amountPaid: number; depositAmount: number | null }, payment: number): PaymentEffect {
  if (payment >= bill.amount - bill.amountPaid - 0.5) return { status: "PAID", amountPaid: bill.amount };
  const amountPaid = Math.round((bill.amountPaid + payment) * 100) / 100;
  return { status: bill.depositAmount !== null && Math.abs(amountPaid - bill.depositAmount) <= 0.01 ? "DEPOSIT_PAID" : "PARTIALLY_PAID", amountPaid };
}

/**
 * Invoice vs order total tolerance: max(RM 5, 2 % of the order total). Below it
 * the difference is rounding / a delivery charge; above it someone should look.
 */
export function amountMismatchesOrder(invoiceAmount: number, orderTotal: number): boolean {
  if (!Number.isFinite(invoiceAmount) || !Number.isFinite(orderTotal)) return false;
  const tolerance = Math.max(5, Math.abs(orderTotal) * 0.02);
  return Math.abs(invoiceAmount - orderTotal) > tolerance;
}

/**
 * Would applying `payment` on top of `alreadyPaid` exceed `total`? A cent of
 * float noise is not an overpayment.
 */
export function isOverpayment(alreadyPaid: number, payment: number, total: number): boolean {
  return alreadyPaid + payment - total > 0.01;
}

/** A stock transfer can be received only once it is on its way (or at least approved/pending). */
export const RECEIVABLE_TRANSFER_STATUSES = ["PENDING", "APPROVED", "IN_TRANSIT"] as const;

export function canReceiveTransfer(status: string | null | undefined): boolean {
  return !!status && (RECEIVABLE_TRANSFER_STATUSES as readonly string[]).includes(status);
}

/** A PO is receivable from SENT onwards until it is complete or cancelled. */
export const RECEIVABLE_ORDER_STATUSES = ["SENT", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED"] as const;

export function canReceiveOrder(status: string | null | undefined): boolean {
  return !!status && (RECEIVABLE_ORDER_STATUSES as readonly string[]).includes(status);
}

export function orderNotReceivableMessage(status: string): string {
  return status === "COMPLETED"
    ? "Order already fully received."
    : status === "CANCELLED"
      ? "Order was cancelled and cannot be received."
      : "PO must be Sent to the supplier before goods can be received.";
}
