import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { AuthError } from "@/lib/auth";
import { requirePaymentFileUser } from "@/lib/inventory/supplier-payment-access";

// POST { billId, reason }: keep a bill out of the files, with the reason. An empty reason lets it go again.
export async function POST(req: NextRequest) {
  try {
    await requirePaymentFileUser(req);
    const { billId, reason } = await req.json().catch(() => ({}));
    if (typeof billId !== "string") return NextResponse.json({ error: "Bill not found" }, { status: 400 });
    const text = typeof reason === "string" ? reason.trim().slice(0, 200) : "";
    const res = await prisma.invoice.updateMany({ where: { id: billId }, data: { paymentHold: text || null } });
    if (res.count === 0) return NextResponse.json({ error: "Bill not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[supplier-payments/hold POST]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
