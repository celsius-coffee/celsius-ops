import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { AuthError } from "@/lib/auth";
import { statusAfterCancelledPayment } from "@/lib/inventory/payment-guards";
import { paymentFileStates } from "@/lib/inventory/payment-file-settle";
import { requirePaymentFileUser } from "@/lib/inventory/supplier-payment-access";

type Ctx = { params: Promise<{ id: string }> };

// GET: the file itself, to upload at the bank.
export async function GET(req: NextRequest, { params }: Ctx) {
  try {
    await requirePaymentFileUser(req);
    const file = await prisma.paymentFile.findUnique({ where: { id: (await params).id } });
    if (!file) return NextResponse.json({ error: "File not found" }, { status: 404 });
    if (file.cancelledAt) return NextResponse.json({ error: "This file was cancelled." }, { status: 409 });
    const company = file.company.replace(/\b(SDN|BHD)\b\.?/gi, "").replace(/[^A-Za-z0-9]+/g, " ").trim().replace(/ /g, "-").toLowerCase();
    return new NextResponse(file.csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${company}-${file.reference}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[supplier-payments/[id] GET]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// DELETE: the file was not sent to the bank. Its bills go back to unpaid; the record stays.
export async function DELETE(req: NextRequest, { params }: Ctx) {
  try {
    const user = await requirePaymentFileUser(req);
    const { id } = await params;
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('supplier-payment-file'))`;
      const sent = [...(await paymentFileStates(tx)).values()].some((b) => b.fileId === id && ["found", "paid", "unclear"].includes(b.result.state));
      if (sent) throw new AuthError("The bank feed shows money sent for this file, so it can't be cancelled. Mark the payments that failed one by one.", 409);
      const done = await tx.paymentFile.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: new Date(), cancelledById: user.id } });
      if (done.count === 0) throw new AuthError("This file is already cancelled or does not exist.", 409);
      const file = await tx.paymentFile.findUniqueOrThrow({ where: { id } });
      const ids = (file.lines as { billId: string }[]).map((l) => l.billId);
      // A bill rejected by hand and put in a later file belongs to that one now.
      const newer = await tx.paymentFile.findMany({ where: { company: file.company, cancelledAt: null, createdAt: { gt: file.createdAt } }, select: { lines: true } });
      const moved = new Set(newer.flatMap((f) => (f.lines as { billId: string }[]).map((l) => l.billId)));
      const bills = await tx.invoice.findMany({
        where: { id: { in: ids.filter((i) => !moved.has(i)) }, status: "INITIATED" }, select: { id: true, amountPaid: true, depositPaidAt: true },
      });
      for (const b of bills) await tx.invoice.updateMany({ where: { id: b.id, status: "INITIATED" }, data: { status: statusAfterCancelledPayment(b) } });
    }, { timeout: 30_000 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[supplier-payments/[id] DELETE]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
