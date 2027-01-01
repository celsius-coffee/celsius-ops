import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserFromHeaders } from "@/lib/auth";
import { markInvoicePaidWithPop } from "@/lib/inventory/mark-invoice-paid";
import { isPayerRole } from "@/lib/inventory/payment-guards";
import { deleteFromStorage } from "@/lib/inventory/pdf-splitter";

// The Telegram picker's stashed metadata (its inline buttons read this). Deleting it on
// resolution keeps the two surfaces in sync so stale "tap to pick" buttons don't linger.
const metaPath = (token: string | null) => (token ? `pop/meta/${token}.json` : null);

export const dynamic = "force-dynamic";

// POST /api/inventory/pending-pops/[id]/confirm   body: { invoiceId }
// A human confirms which candidate invoice an ambiguous POP pays → record its amount (the whole bill, a
// deposit or a part payment) + attach the POP + close the pending record. Mirrors the Telegram "tap to pick" resolution; the money-write
// is the shared, atomic markInvoicePaidWithPop.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const caller = await getUserFromHeaders(req.headers);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isPayerRole(caller.role)) return NextResponse.json({ error: "Only an owner, admin or manager can record a payment." }, { status: 403 });

  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const invoiceId = typeof body.invoiceId === "string" ? body.invoiceId : "";
  if (!invoiceId) return NextResponse.json({ error: "invoiceId is required" }, { status: 400 });

  const pop = await prisma.pendingPop.findUnique({ where: { id } });
  if (!pop) return NextResponse.json({ error: "POP not found" }, { status: 404 });
  if (pop.status !== "OPEN") {
    return NextResponse.json({ error: `This POP was already ${pop.status.toLowerCase()}.` }, { status: 409 });
  }
  if (!pop.candidateInvoiceIds.includes(invoiceId)) {
    return NextResponse.json({ error: "That invoice is not a candidate for this POP." }, { status: 400 });
  }

  const result = await markInvoicePaidWithPop(invoiceId, {
    amount: Number(pop.amount),
    photoUrl: pop.photoUrl,
    paymentRef: pop.referenceNumber,
    paidVia: "Maybank Transfer",
  });

  // Nothing was recorded, so the proof stays open for a person.
  if (result.result === "not-found") return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  if (result.result === "draft") return NextResponse.json({ error: "Check this invoice's amount first, then confirm the payment." }, { status: 409 });
  if (result.result === "changed") return NextResponse.json({ error: "This invoice just changed. Refresh and try again." }, { status: 409 });

  // Paid now OR already settled by another path → either way this POP no longer needs a human
  // pick, so close it (clears the badge on every candidate invoice).
  await prisma.pendingPop.update({
    where: { id },
    data: { status: "RESOLVED", resolvedInvoiceId: invoiceId, resolvedById: caller.id, resolvedAt: new Date() },
  });
  const mp = metaPath(pop.token);
  if (mp) await deleteFromStorage(mp).catch(() => {});

  return NextResponse.json({
    ok: true,
    invoiceId,
    alreadyPaid: result.result === "already-paid",
    ...(result.result === "recorded" ? { status: result.effect.status, amountPaid: result.effect.amountPaid } : {}),
  });
}

// DELETE /api/inventory/pending-pops/[id]/confirm  → "none of these" — dismiss without paying.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const caller = await getUserFromHeaders(req.headers);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isPayerRole(caller.role)) return NextResponse.json({ error: "Only an owner, admin or manager can record a payment." }, { status: 403 });

  const { id } = await params;
  const pop = await prisma.pendingPop.findUnique({ where: { id }, select: { status: true, token: true } });
  if (!pop) return NextResponse.json({ error: "POP not found" }, { status: 404 });
  if (pop.status !== "OPEN") {
    return NextResponse.json({ error: `This POP was already ${pop.status.toLowerCase()}.` }, { status: 409 });
  }
  await prisma.pendingPop.update({
    where: { id },
    data: { status: "DISMISSED", resolvedById: caller.id, resolvedAt: new Date() },
  });
  const mp = metaPath(pop.token);
  if (mp) await deleteFromStorage(mp).catch(() => {});
  return NextResponse.json({ ok: true, dismissed: true });
}
