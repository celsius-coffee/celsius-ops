import { NextRequest, NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import { putBackToUnpaid } from "@/lib/inventory/payment-file-settle";
import { requirePaymentFileUser } from "@/lib/inventory/supplier-payment-access";

// POST { billId }: this one payment of the file failed. Its bill goes back to unpaid.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePaymentFileUser(req);
    const body = await req.json().catch(() => ({}));
    if (typeof body.billId !== "string") return NextResponse.json({ error: "billId is required" }, { status: 400 });
    await putBackToUnpaid((await params).id, body.billId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error("[supplier-payments/[id]/failed]", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
