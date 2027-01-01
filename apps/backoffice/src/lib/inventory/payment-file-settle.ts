// Reads the bank feed for the bills of payment files: shows each one's state,
// marks paid what the bank shows as paid, and puts a failed one back to unpaid.
import type { Prisma } from "@celsius/db";
import { AuthError } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { bankCompany, latestFeed } from "./supplier-payment-data";
import { paymentEffect, statusAfterCancelledPayment } from "./payment-guards";
import { billStates, type BankLine, type BillState, type FileBill } from "./payment-file-state";

type Db = Prisma.TransactionClient | typeof prisma;
type FileRow = { id: string; company: string; payDate: Date; lines: Prisma.JsonValue; createdAt: Date };
export type FileLine = { billId: string; cents: number };
export type StateOf = Map<string, FileBill & { supplier: string; fileId: string; result: BillState }>;

/** How far back files are still followed: late returns come within weeks. */
const FOLLOW_DAYS = 60;
export const PAID_VIA = "bank-payment-file";
export const fileLines = (lines: Prisma.JsonValue) => (Array.isArray(lines) ? (lines as unknown as FileLine[]) : []);
const day = (d: Date) => d.toISOString().slice(0, 10);

/** The state of every bill in these files, by bill. A bill put in a later file belongs to that one. */
export async function paymentFileStates(db: Db = prisma): Promise<StateOf> {
  const files: FileRow[] = await db.paymentFile.findMany({
    where: { cancelledAt: null, createdAt: { gte: new Date(Date.now() - FOLLOW_DAYS * 86_400_000) } },
    orderBy: { createdAt: "asc" }, select: { id: true, company: true, payDate: true, lines: true, createdAt: true },
  });
  const owner = new Map<string, { file: FileRow; cents: number }>();
  for (const file of files) for (const l of fileLines(file.lines)) owner.set(l.billId, { file, cents: l.cents });
  if (owner.size === 0) return new Map();

  const since = new Date(Math.min(...files.map((f) => Math.min(f.payDate.getTime(), f.createdAt.getTime()))) - 2 * 86_400_000);
  const [bills, lines, feed] = await Promise.all([
    db.invoice.findMany({ where: { id: { in: [...owner.keys()] } }, select: { id: true, invoiceNumber: true, status: true, supplier: { select: { name: true } } } }),
    db.bankStatementLine.findMany({
      where: { txnDate: { gte: since } },
      select: { id: true, txnDate: true, amount: true, description: true, reference: true, direction: true, apInvoiceId: true, statement: { select: { accountName: true } } },
    }),
    latestFeed(db, since),
  ]);
  const rows = bills.map((b) => {
    const { file, cents } = owner.get(b.id)!;
    const payDate = day(file.payDate);
    const made = day(new Date(file.createdAt.getTime() + 8 * 3_600_000)); // Malaysian date
    return { billId: b.id, number: b.invoiceNumber, cents, company: file.company, payDate, from: made < payDate ? made : payDate, status: b.status as string, supplier: b.supplier?.name ?? "No supplier", fileId: file.id };
  });
  const bank = (dir: "DR" | "CR"): BankLine[] => lines.filter((l) => l.direction === dir).map((l) => ({
    id: l.id, date: day(l.txnDate), amount: Number(l.amount), description: `${l.description} ${l.reference ?? ""}`, company: bankCompany(l.statement.accountName), billId: l.apInvoiceId,
  }));
  const states = billStates(rows, bank("DR"), bank("CR"), new Map([...feed].map(([company, f]) => [company, f.day])));
  return new Map(rows.map((r) => [r.billId, { ...r, result: states.get(r.billId)! }]));
}

/** Mark paid every started bill whose own transfer is in the bank feed, and link the two. */
export async function settlePaymentFiles(): Promise<{ settled: number; missing: number; returned: number; unclear: number }> {
  const states = [...(await paymentFileStates()).values()];
  let settled = 0;
  for (const b of states) {
    if (b.result.state !== "found") continue;
    const line = b.result.line;
    const done = await prisma.$transaction(async (tx) => {
      const bill = await tx.invoice.findUnique({ where: { id: b.billId }, select: { status: true, amount: true, amountPaid: true, depositAmount: true } });
      if (bill?.status !== "INITIATED") return false;
      const linked = await tx.bankStatementLine.updateMany({ where: { id: line.id, apInvoiceId: null }, data: { apInvoiceId: b.billId, apMatchedAt: new Date(), classifiedBy: "ap-match" } });
      if (linked.count === 0) return false;
      // As the other matchers do: a supplier bill is not an unexplained outflow.
      await tx.bankStatementLine.updateMany({ where: { id: line.id, OR: [{ category: null }, { category: "OTHER_OUTFLOW" }] }, data: { category: "RAW_MATERIALS" } });
      const effect = paymentEffect({ amount: Number(bill.amount), amountPaid: Number(bill.amountPaid), depositAmount: bill.depositAmount === null ? null : Number(bill.depositAmount) }, line.amount);
      const on = new Date(line.date);
      const paid = await tx.invoice.updateMany({
        where: { id: b.billId, status: "INITIATED" },
        data: { ...effect, paidVia: PAID_VIA, ...(effect.status === "PAID" ? { paidAt: on } : effect.status === "DEPOSIT_PAID" ? { depositPaidAt: on } : {}) },
      });
      if (paid.count === 0) throw new Error(`Bill ${b.billId} changed while it was being settled`);
      return true;
    });
    if (done) settled++;
  }
  const count = (s: BillState["state"]) => states.filter((b) => b.result.state === s).length;
  return { settled, missing: count("missing"), returned: count("returned"), unclear: count("unclear") };
}

/**
 * A person says this payment failed: the bill goes back to unpaid and comes up
 * in the next file. Refused while the bank feed shows the money as gone.
 */
export async function putBackToUnpaid(fileId: string, billId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('supplier-payment-file'))`;
    const b = (await paymentFileStates(tx)).get(billId);
    if (!b || b.fileId !== fileId) throw new AuthError("This bill is not in this file any more.", 409);
    const { state } = b.result;
    if (state === "found" || state === "paid" || state === "unclear") throw new AuthError("The bank feed shows this money as sent, so the bill can't go back to unpaid.", 409);
    if (state === "unpaid") throw new AuthError("This bill is already back to unpaid.", 409);
    const bill = await tx.invoice.findUniqueOrThrow({ where: { id: billId }, select: { status: true, amountPaid: true, depositPaidAt: true } });
    // Marked paid before the money came back: take this payment off again.
    const amountPaid = bill.status === "PAID" ? Math.max(0, Math.round(Number(bill.amountPaid) * 100) - b.cents) / 100 : Number(bill.amountPaid);
    const done = await tx.invoice.updateMany({
      where: { id: billId, status: bill.status },
      data: { amountPaid, status: statusAfterCancelledPayment({ amountPaid, depositPaidAt: bill.depositPaidAt }), paidAt: null, paidVia: null },
    });
    if (done.count === 0) throw new AuthError("This bill changed just now. Reload the page and check it.", 409);
    // Tie the returned transfer to the bill, so the next try isn't taken for this one.
    if (b.result.state === "returned") await tx.bankStatementLine.updateMany({ where: { id: b.result.lineId, apInvoiceId: null }, data: { apInvoiceId: billId, apMatchedAt: new Date(), classifiedBy: "ap-match" } });
  }, { timeout: 30_000 });
}
