// Payables' reads (docs/agents/payables/birth-kit.md § 4): bills (Invoice),
// the bank lines matched to them, and their orders' receivings. Read only.
import type { PrismaClient } from "@prisma/client";
import { mytDay, mytStart } from "../core/time";
import type { FlaggedBill, OpenBill, PaidBill, UnbilledLine } from "./checks";

type Db = Pick<PrismaClient, "invoice" | "bankStatementLine">;
const n = (v: unknown) => Number(v ?? 0);
const supplierName = (i: { supplier: { name: string } | null; vendorName: string | null }) => i.supplier?.name ?? i.vendorName ?? "No supplier";

/** Open flags on a bill (Invoice.flags: [{ code, dismissed? }]). */
export function openFlags(flags: unknown): string[] {
  if (!Array.isArray(flags)) return [];
  return flags.filter((f) => f && typeof f === "object" && !(f as { dismissed?: boolean }).dismissed)
    .map((f) => String((f as { code?: unknown }).code ?? "")).filter(Boolean);
}

/** Supplier bills paid on or after `from` (MYT day), with the outgoing bank lines linked to each. */
export async function loadPaidBills(db: Db, from: string): Promise<PaidBill[]> {
  const rows = await db.invoice.findMany({
    where: { status: "PAID", paymentType: "SUPPLIER", paidAt: { gte: mytStart(from) }, amount: { gt: 0 } },
    select: { id: true, invoiceNumber: true, supplierId: true, amount: true, paidAt: true, vendorName: true, supplier: { select: { name: true } }, outlet: { select: { name: true } } },
  });
  const lines = rows.length ? await db.bankStatementLine.findMany({
    where: { apInvoiceId: { in: rows.map((r) => r.id) }, direction: "DR" },
    select: { apInvoiceId: true, amount: true, txnDate: true },
  }) : [];
  const byBill = new Map<string, { amount: number; date: string }[]>();
  for (const l of lines) byBill.set(l.apInvoiceId!, [...(byBill.get(l.apInvoiceId!) ?? []), { amount: n(l.amount), date: mytDay(l.txnDate) }]);
  return rows.map((r) => ({
    id: r.id, number: r.invoiceNumber, supplierId: r.supplierId, supplier: supplierName(r), outlet: r.outlet.name,
    amount: n(r.amount), paidAt: mytDay(r.paidAt!), bankLines: byBill.get(r.id) ?? [],
  }));
}

/** Bills paid on `day` (MYT) that still carry an open warning. */
export async function loadWarnedBills(db: Db, day: string): Promise<FlaggedBill[]> {
  const rows = await db.invoice.findMany({
    where: { status: "PAID", paidAt: { gte: mytStart(day), lt: new Date(mytStart(day).getTime() + 86_400_000) } },
    select: { id: true, invoiceNumber: true, amount: true, flags: true, vendorName: true, supplier: { select: { name: true } }, outlet: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, number: r.invoiceNumber, supplier: supplierName(r), outlet: r.outlet.name, amount: n(r.amount), flags: openFlags(r.flags) }))
    .filter((b) => b.flags.length);
}

/** Supplier bills not yet paid (DRAFT excluded: not a bill yet). */
export async function loadOpenBills(db: Db, short: Map<string, number> = new Map()): Promise<OpenBill[]> {
  const rows = await db.invoice.findMany({
    where: { paymentType: "SUPPLIER", status: { in: ["PENDING", "INITIATED", "OVERDUE", "PARTIALLY_PAID", "DEPOSIT_PAID"] }, amount: { gt: 0 } },
    select: {
      id: true, invoiceNumber: true, amount: true, amountPaid: true, issueDate: true, createdAt: true, dueDate: true, vendorName: true,
      supplier: { select: { name: true } }, outlet: { select: { name: true } }, order: { select: { orderNumber: true, _count: { select: { receivings: true } } } },
      _count: { select: { receivings: true } },
    },
  });
  const linked = rows.length ? new Set((await db.bankStatementLine.findMany({
    where: { apInvoiceId: { in: rows.map((r) => r.id) }, direction: "DR" }, select: { apInvoiceId: true },
  })).map((l) => l.apInvoiceId)) : new Set<string | null>();
  return rows.map((r) => {
    // issueDate carries typos (2012, 2029): fall back to when it was recorded
    const issued = Math.abs(r.issueDate.getTime() - r.createdAt.getTime()) > 180 * 86_400_000 ? r.createdAt : r.issueDate;
    return {
      id: r.id, number: r.invoiceNumber, supplier: supplierName(r), outlet: r.outlet.name,
      amount: Math.max(0, n(r.amount) - n(r.amountPaid)), issued: mytDay(issued), due: r.dueDate ? mytDay(r.dueDate) : null,
      bankLinked: linked.has(r.id), received: (r.order?._count.receivings ?? 0) + r._count.receivings > 0,
      shortRm: r.order ? short.get(r.order.orderNumber) : undefined,
    };
  });
}

/** Ingredient and delivery payments out of the bank in [from, to) with no bill linked. */
export async function loadUnbilledLines(db: Db, from: Date, to: Date): Promise<UnbilledLine[]> {
  const rows = await db.bankStatementLine.findMany({
    where: { direction: "DR", category: { in: ["RAW_MATERIALS", "DELIVERY"] }, apInvoiceId: null, isInterCo: false, txnDate: { gte: from, lt: to } },
    select: { id: true, txnDate: true, description: true, amount: true, category: true, outlet: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, date: mytDay(r.txnDate), description: r.description, amount: n(r.amount), category: String(r.category), outlet: r.outlet?.name ?? null }));
}
