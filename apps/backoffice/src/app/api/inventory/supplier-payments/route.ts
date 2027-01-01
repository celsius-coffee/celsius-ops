import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { AuthError } from "@/lib/auth";
import { mytTodayStr } from "@/lib/inventory/myt-today";
import { m2uCsv, m2uProblems, M2U_MAX_DAYS_AHEAD } from "@/lib/inventory/m2u-biz-file";
import { fileLines, paymentFileStates } from "@/lib/inventory/payment-file-settle";
import { chosenPayments, FILE_STATUSES, paymentKey } from "@/lib/inventory/supplier-payments";
import { loadSupplierPayments } from "@/lib/inventory/supplier-payment-data";
import { requirePaymentFileUser } from "@/lib/inventory/supplier-payment-access";

function payDateOf(raw: unknown): string | null {
  const today = mytTodayStr();
  if (raw === undefined || raw === null || raw === "") return today;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) return null;
  const days = (Date.parse(raw) - Date.parse(today)) / 86_400_000;
  return days >= 0 && days <= M2U_MAX_DAYS_AHEAD ? raw : null;
}

const BAD_DATE = "Choose a payment date from today to 90 days ahead.";

// GET ?payDate=yyyy-mm-dd: each company's next file, what waits and why, and the files already made.
export async function GET(req: NextRequest) {
  try {
    await requirePaymentFileUser(req);
    const payDate = payDateOf(req.nextUrl.searchParams.get("payDate"));
    if (!payDate) return NextResponse.json({ error: BAD_DATE }, { status: 400 });
    const [companies, files, states] = await Promise.all([
      loadSupplierPayments(payDate),
      prisma.paymentFile.findMany({
        orderBy: { createdAt: "desc" }, take: 20,
        select: { id: true, company: true, payDate: true, reference: true, total: true, lines: true, createdAt: true, cancelledAt: true },
      }),
      paymentFileStates(),
    ]);
    const inFiles = new Map((await prisma.invoice.findMany({
      where: { id: { in: files.flatMap((f) => fileLines(f.lines).map((l) => l.billId)) } }, select: { id: true, invoiceNumber: true, status: true, supplier: { select: { name: true } } },
    })).map((i) => [i.id, i]));
    return NextResponse.json({
      payDate,
      companies: companies.map((c) => ({
        company: c.company, bankFeedTo: c.bankFeedTo, balance: c.balance,
        // In a file already, and not in the feed yet: it will still come off that balance.
        onTheWay: [...states.values()].filter((b) => b.company === c.company && (b.result.state === "waiting" || b.result.state === "missing")).reduce((n, b) => n + b.cents, 0) / 100,
        problem: c.problem,
        ready: c.ready.map(({ payment, ...r }) => ({
          ...r, key: paymentKey({ payment, ...r }), amount: payment.cents / 100, bank: payment.bank, accountEnd: payment.account.slice(-4), accountName: payment.name, reference: payment.reference,
        })),
        later: c.later.length,
        held: c.held,
      })),
      files: files.map(({ lines, ...f }) => {
        const bills = fileLines(lines).map((l) => {
          const bill = inFiles.get(l.billId);
          const s = states.get(l.billId);
          // No state of its own: an old file, a cancelled one, or a bill that is in a later file now.
          const result = s?.fileId === f.id ? s.result : { state: bill?.status === "PAID" && !s ? "paid" as const : "unpaid" as const };
          return {
            billId: l.billId, supplier: bill?.supplier?.name ?? "Deleted bill", number: bill?.invoiceNumber ?? "", amount: l.cents / 100,
            // "found" is marked paid at the next bank feed run.
            state: result.state === "found" ? "paid" : result.state,
            date: result.state === "returned" ? result.date : result.state === "missing" ? result.feedTo : null,
          };
        });
        return { ...f, payDate: f.payDate.toISOString().slice(0, 10), total: Number(f.total), bills };
      }),
    });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[supplier-payments GET]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

class Changed extends Error {}

// POST { company, payDate, keys }: make the file from the ticked payments. The list is worked out
// again here; if one of them is not payable as it was shown, nothing is made. The bills go to INITIATED with the file, or not at all.
export async function POST(req: NextRequest) {
  try {
    const user = await requirePaymentFileUser(req);
    const body = await req.json().catch(() => ({}));
    const payDate = payDateOf(body.payDate);
    if (!payDate) return NextResponse.json({ error: BAD_DATE }, { status: 400 });

    const file = await prisma.$transaction(async (tx) => {
      // One file at a time, so two people can't put the same bill in two files.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('supplier-payment-file'))`;
      const list = (await loadSupplierPayments(payDate, tx)).find((c) => c.company !== null && c.company === body.company);
      if (!list?.company) throw new AuthError("Company not found", 404);
      if (list.problem) throw new AuthError(list.problem, 409);
      const chosen = chosenPayments(list.ready, Array.isArray(body.keys) ? body.keys.map(String) : []);
      if (!chosen) throw new Changed();

      const [y, m, d] = payDate.split("-");
      const prefix = `SUP${d}${m}${y.slice(2)}`;
      const made = await tx.paymentFile.count({ where: { company: list.company, reference: { startsWith: prefix } } });
      const content = {
        payDate, reference: `${prefix}${String(made + 1).padStart(2, "0")}`, description: "Supplier payments", payments: chosen.map((r) => r.payment),
      };
      const problems = m2uProblems(content, mytTodayStr());
      if (problems.length) throw new AuthError(problems.join(". "), 422);

      const started = await tx.invoice.updateMany({
        where: { id: { in: chosen.map((r) => r.billId) }, status: { in: [...FILE_STATUSES] } },
        data: { status: "INITIATED" },
      });
      if (started.count !== chosen.length) throw new Changed();
      return tx.paymentFile.create({
        data: {
          company: list.company, payDate: new Date(payDate), reference: content.reference, total: chosen.reduce((n, r) => n + r.payment.cents, 0) / 100,
          lines: chosen.map((r) => ({ billId: r.billId, cents: r.payment.cents })), csv: m2uCsv(content), createdById: user.id,
        },
        select: { id: true, reference: true },
      });
    }, { timeout: 30_000 });
    return NextResponse.json(file, { status: 201 });
  } catch (err) {
    if (err instanceof Changed) return NextResponse.json({ error: "The list changed since you opened it. Check it again, then make the file." }, { status: 409 });
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[supplier-payments POST]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
