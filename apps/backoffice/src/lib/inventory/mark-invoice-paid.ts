import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { paymentEffect, type PaymentEffect } from "@/lib/inventory/payment-guards";
import { detectPaymentFlags, mergeFlags } from "@/lib/inventory/flag-detector";

/** Bills a proof of payment can still pay. A draft's amount isn't confirmed yet. */
const PAYABLE = ["PENDING", "INITIATED", "OVERDUE", "DEPOSIT_PAID", "PARTIALLY_PAID"] as const;

/**
 * Record a proof of payment on an invoice: the whole bill, or a deposit / part payment when the
 * proof is for less than what is owed. Atomic (only if nothing else was recorded meanwhile);
 * attaches the POP receipt to the invoice and its order and runs the duplicate-payment detector.
 * The POP is NOT sent to the supplier (owner's decision, 25 Dec 2026).
 * The flag side effects are best-effort and never throw: a failure there must not fail the
 * payment write.
 */
export async function markInvoicePaidWithPop(
  invoiceId: string,
  opts: { amount: number; photoUrl?: string | null; paymentRef?: string | null; paidVia?: string; popShortLink?: string | null },
): Promise<{ result: "recorded"; effect: PaymentEffect } | { result: "already-paid" | "not-found" | "draft" | "changed" }> {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, status: true, amount: true, amountPaid: true, depositAmount: true, orderId: true },
  });
  if (!invoice) return { result: "not-found" };
  if (invoice.status === "PAID") return { result: "already-paid" };
  if (invoice.status === "DRAFT") return { result: "draft" };

  const effect = paymentEffect(
    { amount: Number(invoice.amount), amountPaid: Number(invoice.amountPaid), depositAmount: invoice.depositAmount == null ? null : Number(invoice.depositAmount) },
    opts.amount,
  );
  const ref = opts.paymentRef ?? null;
  const res = await prisma.invoice.updateMany({
    where: { id: invoiceId, status: { in: [...PAYABLE] }, amountPaid: invoice.amountPaid },
    data: {
      ...effect,
      paidVia: opts.paidVia ?? "Maybank Transfer",
      ...(effect.status === "PAID" ? { paidAt: new Date() } : {}),
      ...(effect.status === "DEPOSIT_PAID" ? { depositPaidAt: new Date(), depositRef: ref } : { paymentRef: ref }),
      ...(opts.photoUrl ? { photos: { push: opts.photoUrl } } : {}),
      ...(opts.popShortLink ? { popShortLink: opts.popShortLink } : {}),
    },
  });
  if (res.count === 0) return { result: "changed" };

  // Attach the POP to the linked order too (best-effort).
  if (opts.photoUrl && invoice.orderId) {
    await prisma.order
      .update({ where: { id: invoice.orderId }, data: { photos: { push: opts.photoUrl } } })
      .catch(() => {});
  }

  // Duplicate-payment / wrong-account detectors (best-effort — never fail the payment write).
  try {
    const newFlags = await detectPaymentFlags({ invoiceId, paymentRef: opts.paymentRef ?? null });
    if (newFlags.length > 0) {
      const cur = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { flags: true } });
      await prisma.invoice.update({
        where: { id: invoiceId },
        data: { flags: mergeFlags(cur?.flags, newFlags) as unknown as Prisma.InputJsonValue },
      });
    }
  } catch (e) {
    console.warn("[mark-invoice-paid] flag detect failed:", e instanceof Error ? e.message : e);
  }

  return { result: "recorded", effect };
}
