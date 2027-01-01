import { NextResponse, NextRequest } from "next/server";
import { dueDateIsBelievable, isUniqueViolation } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { checkModuleAccess, isManagerRole } from "@/lib/check-module-access";
import type { SessionUser } from "@celsius/auth";

// A non-manager may only touch invoices for their own outlet (the outlet is on
// the linked order; ad-hoc / staff-claim invoices have no order and stay
// visible to everyone, mirroring the list route). Managers/owner/admin are
// unrestricted. Without this, any holder of `inventory:invoices` could read —
// or rewrite the payable `amount` of — any outlet's invoice by id.
async function canAccessInvoice(session: SessionUser, invoiceId: string): Promise<boolean> {
  if (isManagerRole(session.role)) return true;
  const inv = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: { outletId: true, billRef: true, order: { select: { outletId: true } } },
  });
  if (!inv) return true; // let the handler return its own 404
  if (!inv.order && inv.billRef) return inv.outletId === session.outletId;
  if (!inv.order) return true; // ad-hoc / staff-claim invoice, no outlet to scope by
  return inv.order.outletId === session.outletId;
}

// Single invoice detail + attach-invoice action from native staff.
// Both reads and the attach flow require `inventory:invoices`.
//
// Attach flow (PATCH with `invoiceNumber` + `dueDate` + optional `photos`):
// turns a GRNI placeholder (auto-created on receiving, with INV-NNNN
// number, no due date, status=PENDING) into a real supplier invoice.
// Once attached the invoice drops out of the "Pending Invoice" card
// and into the regular Payable list.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await checkModuleAccess(req, "inventory:invoices");
  if (!guard.ok) return guard.response;
  const { id } = await params;
  if (!(await canAccessInvoice(guard.session, id))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const invoice = await prisma.invoice.findUnique({
    where: { id },
    include: {
      supplier: { select: { id: true, name: true, phone: true } },
      order: {
        select: {
          id: true,
          orderNumber: true,
          status: true,
          totalAmount: true,
          outlet: { select: { name: true, code: true } },
        },
      },
    },
  });
  if (!invoice) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  // Serialize Prisma Decimals to numbers (raw Prisma emits them as strings),
  // mirroring the list route (apps/staff/src/app/api/invoices/route.ts). The
  // native detail screen (apps/staff-native/app/(staff)/invoices/[id].tsx)
  // reads amount/amountPaid/depositAmount and order.totalAmount as numbers.
  return NextResponse.json({
    ...invoice,
    amount: Number(invoice.amount),
    amountPaid: invoice.amountPaid != null ? Number(invoice.amountPaid) : null,
    depositAmount:
      invoice.depositAmount != null ? Number(invoice.depositAmount) : null,
    order: invoice.order
      ? { ...invoice.order, totalAmount: Number(invoice.order.totalAmount) }
      : null,
  });
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const guard = await checkModuleAccess(req, "inventory:invoices");
  if (!guard.ok) return guard.response;
  const { id } = await params;
  if (!(await canAccessInvoice(guard.session, id))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const body = await req.json();
  const { invoiceNumber, dueDate, photos, amount, notes } = body;

  const data: Record<string, unknown> = {};
  if (typeof invoiceNumber === "string" && invoiceNumber.trim()) {
    data.invoiceNumber = invoiceNumber.trim();
  }
  if (typeof dueDate === "string" && dueDate) {
    data.dueDate = new Date(dueDate);
  }
  if (Array.isArray(photos)) {
    data.photos = photos;
  }
  if (typeof amount === "number" && Number.isFinite(amount)) {
    data.amount = amount;
  }
  if (typeof notes === "string") {
    data.notes = notes || null;
  }

  // The same rules as Office: once a payment has started, what was paid for
  // can't change here, and one supplier number belongs to one bill.
  const current = await prisma.invoice.findUnique({
    where: { id },
    select: { status: true, issueDate: true, invoiceNumber: true, supplierId: true, order: { select: { supplierId: true } } },
  });
  if (!current) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const refuse = (error: string, code: string) => NextResponse.json({ error, code }, { status: 409 });
  const changesBill = Object.keys(data).some((k) => k !== "notes");
  if (changesBill && !["DRAFT", "PENDING", "OVERDUE"].includes(current.status)) {
    return refuse("A payment was already started on this invoice, so it can only be changed in Office.", "LOCKED_AFTER_PAYMENT");
  }
  if (data.amount !== undefined && !(Number(data.amount) > 0)) {
    return NextResponse.json({ error: "The amount must be more than 0." }, { status: 400 });
  }
  if (data.dueDate && !dueDateIsBelievable(current.issueDate, data.dueDate as Date)) {
    return NextResponse.json({ error: "The due date is before the invoice date.", code: "DUE_BEFORE_ISSUE" }, { status: 400 });
  }
  const supplierId = current.supplierId ?? current.order?.supplierId;
  const plain = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (data.invoiceNumber && supplierId && plain(String(data.invoiceNumber)) !== plain(current.invoiceNumber)) {
    const same = await prisma.$queryRaw<{ invoiceNumber: string }[]>`
      SELECT i."invoiceNumber" FROM "Invoice" i LEFT JOIN "Order" o ON o.id = i."orderId"
      WHERE i.id <> ${id} AND COALESCE(i."supplierId", o."supplierId") = ${supplierId}
        AND lower(regexp_replace(i."invoiceNumber", '[^A-Za-z0-9]', '', 'g')) = ${plain(String(data.invoiceNumber))} LIMIT 1`;
    if (same.length) return refuse(`This supplier already has invoice ${same[0].invoiceNumber}. Check that it isn't the same bill.`, "DUPLICATE_INVOICE");
  }

  const update = prisma.invoice.update({
    where: { id },
    data,
    select: {
      id: true,
      invoiceNumber: true,
      amount: true,
      status: true,
      dueDate: true,
      photos: true,
    },
  });
  try {
    return NextResponse.json(await update);
  } catch (e) {
    if (isUniqueViolation(e)) return refuse("This supplier already has an invoice with that number.", "DUPLICATE_INVOICE");
    throw e;
  }
}
