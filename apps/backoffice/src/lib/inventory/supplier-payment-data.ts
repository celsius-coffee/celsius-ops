// Reads what supplier-payments.ts needs, one list per paying company.
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { mytTodayStr } from "./myt-today";
import { FILE_STATUSES, feedProblem, selectPayments, type Debit, type PayBill } from "./supplier-payments";

const day = (d: Date) => d.toISOString().slice(0, 10);
/** Bank lines and due dates are stored at UTC midnight of the Malaysian date. */
const HISTORY_DAYS = 400;

type Db = Prisma.TransactionClient | typeof prisma;

export async function loadSupplierPayments(payDate: string, db: Db = prisma) {
  const today = mytTodayStr();
  const since = new Date(Date.parse(today) - HISTORY_DAYS * 86_400_000);
  const [bills, outlets, lastLines] = await Promise.all([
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
    db.bankStatement.findMany({
      where: { statementDate: { gte: since } },
      select: { accountName: true, lines: { orderBy: { txnDate: "desc" }, take: 1, select: { txnDate: true } } },
    }),
  ]);
  const supplierIds = [...new Set(bills.flatMap((b) => (b.supplier ? [b.supplier.id] : [])))];
  const [others, debits] = await Promise.all([
    db.invoice.findMany({ where: { supplierId: { in: supplierIds } }, select: { id: true, supplierId: true, invoiceNumber: true, status: true } }),
    db.bankStatementLine.findMany({
      where: { direction: "DR", txnDate: { gte: since } },
      select: { txnDate: true, amount: true, description: true, reference: true, apInvoiceId: true },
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
  const bankDebits: Debit[] = debits.map((d) => ({
    date: day(d.txnDate), amount: Number(d.amount), description: `${d.description} ${d.reference ?? ""}`, billId: d.apInvoiceId,
  }));

  // "CELSIUS COFFEE SDN. BHD. (4384)" is the account of "CELSIUS COFFEE SDN. BHD."
  const lastLine = new Map<string, string>();
  for (const s of lastLines) {
    const company = (s.accountName ?? "").replace(/\s*\(\d+\)\s*$/, "");
    const d = s.lines[0] && day(s.lines[0].txnDate);
    if (d && d > (lastLine.get(company) ?? "")) lastLine.set(company, d);
  }

  const companies: (string | null)[] = [...new Set(outlets.map((o) => o.companyName!))].sort();
  if (payBills.some((b) => !b.company)) companies.push(null);
  return companies.map((company) => ({
    company,
    bankFeedTo: company ? lastLine.get(company) ?? null : null,
    problem: company ? feedProblem(lastLine.get(company) ?? null, today) : null,
    ...selectPayments(payBills.filter((b) => b.company === company), otherBills, bankDebits, payDate),
  }));
}
