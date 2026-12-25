// Has the bank already paid this bill? Used to stop a second payment when an
// invoice is still INITIATED/PENDING in the app only because its proof of
// payment was never captured (the main cause of the 2026 same-day doubles).
//
// A bank debit counts when its amount equals the bill (±RM0.01) and its
// narration quotes the invoice number. Pure matcher + a small DB loader.

import { prisma } from "@/lib/prisma";
import { digitRuns, invoiceRefInDesc } from "./ap-match-lib";
import { narrationRefs } from "./repeat-debits";

export type BankDebit = {
  id: string;
  txnDate: Date;
  amount: number;
  description: string;
  reference: string | null;
  account: string | null;
  apInvoiceId: string | null;
};

/** Digits of the invoice number, leading zeros kept ("365IN2612-0010" → "36526120010"). */
const wholeDigits = (n: string) => n.replace(/\D/g, "");

/** True when the narration quotes this invoice number. */
export function narrationQuotesInvoice(invoiceNumber: string | null | undefined, desc: string): boolean {
  const num = (invoiceNumber ?? "").trim();
  if (!num || /^grni/i.test(num)) return false; // placeholders never appear in a bank narration
  const whole = wholeDigits(num);
  if (whole.length >= 4 && narrationRefs(desc).has(whole)) return true;
  // Looser fallback for narrations that drop a prefix ("1255" for "INV-1255"):
  // only with a distinctive number, so dates and amounts don't collide.
  if (whole.replace(/^0+/, "").length >= 4 && invoiceRefInDesc(num, digitRuns(desc.toLowerCase()))) return true;
  return false;
}

/** The bank debits that already paid this bill, if any. */
export function findPayingDebits(
  invoice: { id: string; invoiceNumber: string | null; amount: number },
  debits: BankDebit[],
): BankDebit[] {
  return debits.filter(
    (d) =>
      Math.abs(d.amount - invoice.amount) <= 0.01 &&
      (d.apInvoiceId === null || d.apInvoiceId === invoice.id) &&
      narrationQuotesInvoice(invoice.invoiceNumber, d.description),
  );
}

/** Load recent bank debits of this amount and check them against the bill. */
export async function bankAlreadyPaid(
  invoice: { id: string; invoiceNumber: string | null; amount: number; issueDate?: Date | null },
): Promise<BankDebit[]> {
  const since = invoice.issueDate ? new Date(invoice.issueDate.getTime() - 7 * 86_400_000) : new Date(Date.now() - 180 * 86_400_000);
  const rows = await prisma.bankStatementLine.findMany({
    where: {
      direction: "DR",
      txnDate: { gte: since },
      amount: { gte: invoice.amount - 0.01, lte: invoice.amount + 0.01 },
    },
    select: {
      id: true, txnDate: true, amount: true, description: true, reference: true, apInvoiceId: true,
      statement: { select: { accountName: true } },
    },
    take: 200,
  });
  return findPayingDebits(
    invoice,
    rows.map((r) => ({
      id: r.id, txnDate: r.txnDate, amount: Number(r.amount), description: r.description,
      reference: r.reference, account: r.statement?.accountName ?? null, apInvoiceId: r.apInvoiceId,
    })),
  );
}

/**
 * Settle INITIATED bills the bank has visibly paid: amount exact and the
 * narration quotes the invoice number. Links the bank line as the proof and
 * marks the bill PAID (paidVia 'bank-ap-match'), so finance never sees it as
 * unpaid again. Each bank line settles at most one bill.
 */
export async function settleInitiatedFromBank(opts: { commit?: boolean; sinceDays?: number } = {}) {
  const { writeApMatch } = await import("./ap-match");
  const since = new Date(Date.now() - (opts.sinceDays ?? 120) * 86_400_000);
  const invoices = await prisma.invoice.findMany({
    where: { status: "INITIATED", issueDate: { gte: since } },
    select: { id: true, invoiceNumber: true, amount: true, issueDate: true, vendorName: true, supplier: { select: { name: true } } },
  });
  const used = new Set<string>();
  const settled: { invoiceNumber: string | null; amount: number; bankDate: string; account: string | null }[] = [];
  for (const inv of invoices) {
    const amount = Number(inv.amount);
    const hits = (await bankAlreadyPaid({ id: inv.id, invoiceNumber: inv.invoiceNumber, amount, issueDate: inv.issueDate }))
      .filter((h) => h.apInvoiceId === null && !used.has(h.id));
    if (hits.length !== 1) continue; // none, or ambiguous: leave it for a person
    const hit = hits[0];
    used.add(hit.id);
    const bankDate = hit.txnDate.toISOString().slice(0, 10);
    if (opts.commit) {
      await writeApMatch({
        invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, payee: inv.supplier?.name ?? inv.vendorName ?? "",
        amount, issueDate: inv.issueDate.toISOString().slice(0, 10), outletId: null,
        bankLineId: hit.id, bankDesc: hit.description, bankDate, bankCategory: null,
        score: 1, tier: "auto", reasons: ["INITIATED bill; bank debit quotes the invoice number with the exact amount"],
        alreadyPaid: false, linkOnly: false,
      });
    }
    settled.push({ invoiceNumber: inv.invoiceNumber, amount, bankDate, account: hit.account });
  }
  return { committed: !!opts.commit, settled };
}
