import { NextRequest, NextResponse } from "next/server";
import { verifyServiceToken } from "@celsius/auth";
import { prisma } from "@/lib/prisma";
import { getUserFromHeaders } from "@/lib/auth";
import { isPayerRole } from "@/lib/inventory/payment-guards";
import { answerBill, answerOrder, DeliveryRefused, linkByHand, paperReadOf, readDelivery } from "@/lib/inventory/read-delivery";

export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

/** The photos of a delivery, what was read off them, and the bill in question. */
export async function GET(req: NextRequest, { params }: Params) {
  const caller = await getUserFromHeaders(req.headers);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const row = await prisma.receiving.findUnique({ where: { id }, select: { invoicePhotos: true, paperRead: true, supplierId: true, invoiceId: true } });
  if (!row) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const read = paperReadOf(row.paperRead);
  const bill = read?.question
    ? await prisma.invoice.findUnique({ where: { id: read.question.invoiceId }, select: { id: true, invoiceNumber: true, billRef: true, amount: true, issueDate: true, outlet: { select: { name: true } } } })
    : null;
  const order = read?.orderQuestion
    ? await prisma.order.findUnique({ where: { id: read.orderQuestion }, select: { id: true, orderNumber: true, createdAt: true, items: { select: { product: { select: { name: true } } } } } })
    : null;
  return NextResponse.json({
    photos: row.invoicePhotos,
    read,
    supplierId: row.supplierId,
    order: order && { id: order.id, number: order.orderNumber, date: order.createdAt.toISOString(), items: order.items.map((i) => i.product.name) },
    bill: bill && { id: bill.id, number: bill.invoiceNumber, ref: bill.billRef, amount: Number(bill.amount), issueDate: bill.issueDate.toISOString(), outlet: bill.outlet.name },
  });
}

/** read: read the photos (the staff app calls this too). link: link the open lines. bill, order: is this one for it? */
export async function POST(req: NextRequest, { params }: Params) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const bearer = (req.headers.get("authorization") ?? "").match(/^Bearer\s+(.+)$/i)?.[1];
  const fromStaffApp = !!bearer && (await verifyServiceToken(bearer, "inventory.read-delivery"));
  const caller = fromStaffApp ? null : await getUserFromHeaders(req.headers);
  if (!fromStaffApp && !caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    if (body.action === "read") return NextResponse.json({ read: await readDelivery(id) });
    if (!caller || !isPayerRole(caller.role)) {
      return NextResponse.json({ error: "Only a manager, admin or owner can change this." }, { status: 403 });
    }
    if (body.action === "link" && Array.isArray(body.lines)) {
      return NextResponse.json({ read: await linkByHand(id, { supplierId: body.supplierId || null, lines: body.lines }, caller.id) });
    }
    if (body.action === "bill" && typeof body.invoiceId === "string" && typeof body.same === "boolean") {
      return NextResponse.json({ read: await answerBill(id, body.invoiceId, body.same, caller.id) });
    }
    if (body.action === "order" && typeof body.orderId === "string" && typeof body.same === "boolean") {
      return NextResponse.json({ read: await answerOrder(id, body.orderId, body.same) });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    if (err instanceof DeliveryRefused) return NextResponse.json({ error: err.message }, { status: 409 });
    console.error("[receivings paper]", err);
    return NextResponse.json({ error: "Not saved. Try again." }, { status: 500 });
  }
}
