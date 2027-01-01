import { NextRequest, NextResponse } from "next/server";
import { buyer } from "@celsius/agents";
import { prisma } from "@/lib/prisma";
import { bridgeAllowed } from "@/lib/supplier-groups/bridge";
import { notePurchaseOrderSentByHand } from "@/lib/inventory/procurement-po-send";

export const dynamic = "force-dynamic";

// The phone with 019-785 1512. GET: the messages people approved, oldest first
// (none while sending is off). POST { id, status }: SENDING takes one, and only
// one taker gets it; SENT or FAILED closes it. A message taken but never closed
// is not handed out again: someone checks the phone, so nothing goes twice.
export async function GET(req: NextRequest) {
  if (!(await bridgeAllowed(req.headers, "phone"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const on = await buyer.groupSwitches(prisma);
  if (!on.sending) return NextResponse.json({ sending: false, messages: [] });
  const rows = await prisma.supplierOutbox.findMany({
    where: { status: "QUEUED", ...(on.orders ? {} : { source: { not: "order" } }), supplier: { waGroupJid: { not: null } } }, orderBy: { approvedAt: "asc" }, take: 20,
    select: { id: true, body: true, supplier: { select: { name: true, waGroupName: true, waGroupJid: true } } },
  });
  return NextResponse.json({ sending: true, messages: rows.map((r) => ({ id: r.id, supplier: r.supplier.name, group: r.supplier.waGroupName, groupJid: r.supplier.waGroupJid, text: r.body })) });
}

export async function POST(req: NextRequest) {
  if (!(await bridgeAllowed(req.headers, "phone"))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id, status, note } = (await req.json().catch(() => ({}))) as { id?: string; status?: string; note?: string };
  if (!id || !["SENDING", "SENT", "FAILED"].includes(status ?? "")) return NextResponse.json({ error: "id and status SENDING, SENT or FAILED required" }, { status: 400 });
  if (status === "SENDING" && !(await buyer.groupSendingOn(prisma))) return NextResponse.json({ error: "Sending is switched off" }, { status: 409 });
  // An order someone cancelled, or sent by hand meanwhile, must not go out a second time.
  if (status === "SENDING") {
    const m = await prisma.supplierOutbox.findUnique({ where: { id }, select: { source: true, orderIds: true } });
    if (m?.source === "order" && !(await buyer.groupSwitches(prisma)).orders) return NextResponse.json({ error: "Sending orders is switched off" }, { status: 409 });
    if (m?.source === "order" && (await prisma.order.count({ where: { id: { in: m.orderIds }, status: "APPROVED" } })) !== m.orderIds.length) {
      await prisma.supplierOutbox.updateMany({ where: { id, status: "QUEUED" }, data: { status: "CANCELLED", note: "The order changed before it was sent" } });
      return NextResponse.json({ error: "The order was sent or cancelled meanwhile: do not send it" }, { status: 409 });
    }
  }
  const now = new Date();
  const { count } = await prisma.supplierOutbox.updateMany({
    where: { id, status: status === "SENDING" ? "QUEUED" : "SENDING" },
    data: status === "SENDING" ? { status, startedAt: now } : { status, sentAt: status === "SENT" ? now : null, note: typeof note === "string" ? note.slice(0, 300) : null },
  });
  if (!count) return NextResponse.json({ error: "Not in the right state: do not send it" }, { status: 409 });

  // An order that went out this way moves on, as "Mark as sent" does.
  if (status === "SENT") {
    const m = await prisma.supplierOutbox.findUnique({ where: { id }, select: { source: true, orderIds: true, approvedById: true } });
    if (m?.source === "order") {
      const by = await prisma.user.findUnique({ where: { id: m.approvedById }, select: { name: true } });
      for (const orderId of m.orderIds) {
        const moved = await prisma.order.updateMany({ where: { id: orderId, status: "APPROVED" }, data: { status: "AWAITING_DELIVERY", sentAt: now } });
        if (!moved.count) continue;
        const order = await prisma.order.findUnique({ where: { id: orderId }, include: { supplier: true, outlet: true, items: { include: { product: true, productPackage: true } } } });
        if (order) await notePurchaseOrderSentByHand(order, by?.name ?? "Office").catch((e) => console.error("[supplier-outbox] order note failed:", e));
      }
    }
  }
  return NextResponse.json({ ok: true });
}
