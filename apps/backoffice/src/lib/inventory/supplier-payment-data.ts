// Reads what supplier-payments.ts needs, one list per paying company.
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { mytTodayStr } from "./myt-today";
import { returnedDebits } from "./payment-file-state";
import { FILE_STATUSES, feedProblem, selectPayments, type Debit, type PayBill } from "./supplier-payments";

const day = (d: Date) => d.toISOString().slice(0, 10);
/** Bank lines and due dates are stored at UTC midnight of the Malaysian date. */
const HISTORY_DAYS = 400;

type Db = Prisma.TransactionClient | typeof prisma;

/** "CELSIUS COFFEE SDN. BHD. (4384)" is the account of "CELSIUS COFFEE SDN. BHD." */
export const bankCompany = (accountName: string | null) => (accountName ?? "").replace(/\s*\(\d+\)\s*$/, "");

/** The last day each company's bank feed reaches, and the balance that day. */
export async function latestFeed(db: Db, since: Date): Promise<Map<string, { day: string; balance: number }>> {
  const statements = await db.bankStatement.findMany({
    where: { lines: { some: { txnDate: { gte: since } } } },
    select: { accountName: true, closingBalance: true, lines: { orderBy: { txnDate: "desc" }, take: 1, select: { txnDate: true } } },
  });
  const latest = new Map<string, { day: string; balance: number }>();
  for (const s of statements) {
    const company = bankCompany(s.accountName);
    const d = s.lines[0] && day(s.lines[0].txnDate);
    if (d && d > (latest.get(company)?.day ?? "")) latest.set(company, { day: d, balance: Number(s.closingBalance) });
  }
  return latest;
}

export async function loadSupplierPayments(payDate: string, db: Db = prisma) {
  const today = mytTodayStr();
  const since = new Date(Date.parse(today) - HISTORY_DAYS * 86_400_000);
  const [bills, outlets, feed] = await Promise.all([
    db.invoice.findMany({
      where: {
        status: { in: [...FILE_STATUSES] },
        OR: [{ paymentType: "SUPPLIER" }, { paymentType: null }],
        AND: { OR: [{ dueDate: null }, { dueDate: { lte: new Date(payDate) } }, { depositAmount: { gt: 0 } }] },
      },
      select: {
        id: true, invoiceNumber: true, status: true, amount: true, amountPaid: true, depositAmount: true, issueDate: true, dueDate: true,
        photos: true, aiPrefilledAt: true, paymentHold: true,
        outlet: { select: { name: true, companyName: true } },
        supplier: { select: { id: true, name: true, bankName: true, bankAccountNumber: true, bankAccountName: true, registrationNumber: true, paymentHold: true } },
      },
    }),
    db.outlet.findMany({ where: { companyName: { not: null } }, select: { companyName: true } }),
    latestFeed(db, since),
  ]);
  const supplierIds = [...new Set(bills.flatMap((b) => (b.supplier ? [b.supplier.id] : [])))];
  const [others, bankLines] = await Promise.all([
    db.invoice.findMany({ where: { supplierId: { in: supplierIds } }, select: { id: true, supplierId: true, invoiceNumber: true, status: true } }),
    db.bankStatementLine.findMany({
      where: { txnDate: { gte: since }, OR: [{ direction: "DR" }, { description: { contains: "RETURN", mode: "insensitive" } }, { description: { contains: "REVERS", mode: "insensitive" } }] },
      select: { txnDate: true, amount: true, description: true, reference: true, direction: true, apInvoiceId: true },
    }),
  ]);

  const payBills: PayBill[] = bills.map((b) => ({
    id: b.id,
    number: b.invoiceNumber,
    status: b.status,
    amount: Number(b.amount),
    amountPaid: Number(b.amountPaid),
    depositAmount: b.depositAmount === null ? null : Number(b.depositAmount),
    issueDate: day(b.issueDate),
    dueDate: b.dueDate ? day(b.dueDate) : null,
    fileCount: b.photos.length,
    unverified: b.aiPrefilledAt !== null,
    hold: b.paymentHold,
    company: b.outlet.companyName,
    outlet: b.outlet.name,
    supplier: b.supplier && {
      id: b.supplier.id, name: b.supplier.name, bankName: b.supplier.bankName, accountNumber: b.supplier.bankAccountNumber,
      accountName: b.supplier.bankAccountName, registrationNumber: b.supplier.registrationNumber, hold: b.supplier.paymentHold,
    },
  }));
  const otherBills = others.map((o) => ({ id: o.id, supplierId: o.supplierId, number: o.invoiceNumber, status: o.status }));
  const side = (direction: "DR" | "CR"): Debit[] => bankLines.filter((l) => l.direction === direction).map((l) => ({
    date: day(l.txnDate), amount: Number(l.amount), description: `${l.description} ${l.reference ?? ""}`, billId: l.apInvoiceId,
  }));
  // Money the bank sent back did not pay anything.
  const sent = side("DR");
  const back = returnedDebits(sent, side("CR"));
  const bankDebits = sent.filter((d) => !back.has(d));

  const companies: (string | null)[] = [...new Set(outlets.map((o) => o.companyName!))].sort();
  if (payBills.some((b) => !b.company)) companies.push(null);
  return companies.map((company) => ({
    company,
    bankFeedTo: (company && feed.get(company)?.day) || null,
    balance: company ? feed.get(company)?.balance ?? null : null,
    problem: company ? feedProblem(feed.get(company)?.day ?? null, today) : null,
    ...selectPayments(payBills.filter((b) => b.company === company), otherBills, bankDebits, payDate),
  }));
}
