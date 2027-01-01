import { NextRequest, NextResponse } from "next/server";
import { buyer } from "@celsius/agents";
import { prisma } from "@/lib/prisma";
import { loadPoApprovalRule, poApprovalCounts, poApproverWords } from "@celsius/shared";
import { AuthError, requireRole, type SessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

// POST: a person approves the exact words for a supplier's group. { supplierId, text }
// from the chat, or { orderId, text } for a purchase order. DELETE ?id= takes one
// back while it still waits. Same roles as writing to a supplier on the 5369 number.
async function buyerRole(req: NextRequest): Promise<{ user: SessionUser; res: null } | { user: null; res: NextResponse }> {
  try {
    return { user: await requireRole(req.headers, "OWNER", "ADMIN", "MANAGER"), res: null };
  } catch (e) {
    if (e instanceof AuthError) return { user: null, res: NextResponse.json({ error: e.message }, { status: e.status }) };
    throw e;
  }
}

export async function POST(req: NextRequest) {
  const { user, res } = await buyerRole(req);
  if (res) return res;
  const b = (await req.json().catch(() => ({}))) as { supplierId?: string; orderId?: string; text?: string };
  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (!text || text.length > 4000) return NextResponse.json({ error: "Write a message of up to 4,000 characters" }, { status: 400 });
  const on = await buyer.groupSwitches(prisma);
  if (b.orderId && !on.orders) return NextResponse.json({ error: "Orders don't go out from 019-785 1512 yet. Send it with the WhatsApp button." }, { status: 409 });
  if (!on.sending) return NextResponse.json({ error: "Sending from 019-785 1512 is not switched on yet." }, { status: 409 });

  const order = b.orderId ? await prisma.order.findUnique({ where: { id: b.orderId }, select: { id: true, status: true, supplierId: true, approvedById: true, approvedAt: true, approvedBy: { select: { role: true } } } }) : null;
  if (b.orderId && order?.status !== "APPROVED") return NextResponse.json({ error: "Only an approved order that was not sent yet can go to the group" }, { status: 409 });
  if (order) {
    const rule = await loadPoApprovalRule(prisma);
    if (!poApprovalCounts(rule, { approvedById: order.approvedById, approvedByRole: order.approvedBy?.role ?? null, approvedAt: order.approvedAt }))
      return NextResponse.json({ error: `Not sent. Ask ${poApproverWords(rule)} to approve this order first.` }, { status: 403 });
  }
  const supplierId = order?.supplierId ?? b.supplierId;
  const supplier = supplierId ? await prisma.supplier.findUnique({ where: { id: supplierId }, select: { id: true, waGroupJid: true } }) : null;
  if (!supplier?.waGroupJid) return NextResponse.json({ error: "This supplier has no WhatsApp group linked" }, { status: 409 });

  const row = await prisma.$transaction(async (tx) => {
    if (order) {
      // one press at a time per order, so a double tap can't queue it twice
      await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${`supplier-outbox:${order.id}`}))`;
      if (await tx.supplierOutbox.findFirst({ where: { source: "order", orderIds: { has: order.id }, status: { in: ["QUEUED", "SENDING", "SENT"] } }, select: { id: true } })) return null;
    }
    return tx.supplierOutbox.create({ data: { supplierId: supplier.id, orderIds: order ? [order.id] : [], source: order ? "order" : "chat", body: text, approvedById: user.id } });
  });
  if (!row) return NextResponse.json({ error: "This order is already on its way to the group" }, { status: 409 });
  return NextResponse.json({ id: row.id, status: row.status });
}

export async function DELETE(req: NextRequest) {
  const { res } = await buyerRole(req);
  if (res) return res;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const { count } = await prisma.supplierOutbox.updateMany({ where: { id, status: "QUEUED" }, data: { status: "CANCELLED" } });
  return count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Too late: it is being sent or was sent" }, { status: 409 });
}
