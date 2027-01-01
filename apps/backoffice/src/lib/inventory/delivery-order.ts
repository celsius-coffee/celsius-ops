// The order behind a photographed delivery. Staff never choose one: an open
// order is found from the paper, and goods nobody ordered in the system get a
// finished order recorded for them (owner, 1 Jan 2027: "if there's no order, you
// create the order. If there is an order, you match them"). A recorded order was
// never approved and is never sent; see isDeliveryOrder in packages/db.

import {
  deliveryOrderTag, isDeliveryOrder, isWaitingForInvoice, nextPlaceholderNumber, openPaperLines, orderedOnLine, packFactor, paperUse, poLineFor, reconcilePoReceipts, usualDeposit,
  type OrderStatus, type PaperRead, type Prisma,
} from "@celsius/db";
import { pickOrder } from "./delivery-match";
import { supersedePlaceholders } from "./supersede-placeholders";

type Tx = Prisma.TransactionClient;
const DAY_MS = 86_400_000;
const asJson = (read: PaperRead) => read as unknown as Prisma.InputJsonValue;
const round = (n: number, dp: number) => Number(n.toFixed(dp));

/** Approved onwards. A draft or a suggestion isn't an order until someone approves it. */
const OPEN: OrderStatus[] = ["APPROVED", "SENT", "CONFIRMED", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED"];
/** An order older than this that is still open was forgotten, not delivered today. */
const ORDER_DAYS = 60;

const loadDelivery = (tx: Tx, id: string) =>
  tx.receiving.findUniqueOrThrow({
    where: { id },
    select: {
      id: true, orderId: true, invoiceId: true, outletId: true, supplierId: true, receivedById: true, receivedAt: true, invoicePhotos: true,
      outlet: { select: { code: true } },
      order: { select: { id: true, clientRequestId: true } },
      invoice: { select: { orderId: true, paymentType: true } },
      items: { select: { id: true, productId: true, productPackageId: true, orderedQty: true, receivedQty: true, productPackage: { select: { conversionFactor: true } } } },
    },
  });
type Delivery = Awaited<ReturnType<typeof loadDelivery>>;

/**
 * Find or record the order, or bring it up to date after lines were linked.
 * Saves and returns the reading. `chosen` is an order a person confirmed.
 */
export async function placeOrder(tx: Tx, receivingId: string, read: PaperRead, chosen: string | null = null): Promise<PaperRead> {
  const save = async (next: PaperRead) => {
    await tx.receiving.update({ where: { id: receivingId }, data: { paperRead: asJson(next) } });
    return next;
  };
  const d = await loadDelivery(tx, receivingId);
  // Goods that came in another way have their record there.
  if (!d.supplierId || read.alreadyIn || read.question?.hold === "delivery") return save(read);

  if (d.order) {
    if (isDeliveryOrder(d.order.clientRequestId)) await writeLines(tx, d, d.order.id, read);
    else await receiveOn(tx, d, d.order.id, read);
    return save(read);
  }

  if (!chosen) {
    const open = await tx.order.findMany({
      where: {
        orderType: "PURCHASE_ORDER", outletId: d.outletId, supplierId: d.supplierId, status: { in: OPEN }, id: { notIn: read.notOrders },
        createdAt: { gte: new Date(d.receivedAt.getTime() - ORDER_DAYS * DAY_MS), lte: d.receivedAt },
      },
      select: { id: true, orderNumber: true, createdAt: true, deliveryDate: true, items: { select: { productId: true } }, invoices: { select: { invoiceNumber: true } } },
    });
    const found = pickOrder(
      open.map((o) => ({ id: o.id, number: o.orderNumber, date: o.deliveryDate ?? o.createdAt, productIds: o.items.map((i) => i.productId), billNumbers: o.invoices.map((i) => i.invoiceNumber) })),
      {
        poNumber: read.poNumber, documentNumber: read.documentNumber, date: d.receivedAt, openLines: openPaperLines(read),
        productIds: read.lines.flatMap((l) => (l.state === "linked" && l.productId ? [l.productId] : [])),
      },
    );
    if (found && !found.certain) return save({ ...read, orderQuestion: found.order.id });
    chosen = found?.order.id ?? null;
  }

  const next: PaperRead = { ...read, orderQuestion: null, matchedAt: chosen ? new Date().toISOString() : null };
  if (chosen) {
    await receiveOn(tx, d, chosen, next);
  } else if (d.invoice?.paymentType !== "STAFF_CLAIM" && !d.invoice?.orderId) {
    // A claim is already the record of what the staff member bought.
    const made = await tx.order.create({
      data: {
        orderNumber: await nextNumber(tx, d.outlet.code), orderType: "PURCHASE_ORDER", status: "COMPLETED",
        outletId: d.outletId, supplierId: d.supplierId, createdById: d.receivedById, clientRequestId: deliveryOrderTag(d.id),
        notes: "Recorded from the delivery photo. There was no order, and nothing was sent to the supplier.",
      },
      select: { id: true },
    });
    await tx.receiving.update({ where: { id: d.id }, data: { orderId: made.id } });
    await writeLines(tx, d, made.id, next);
  }
  return save(next);
}

async function nextNumber(tx: Tx, outletCode: string): Promise<string> {
  const prefix = `CC-${outletCode}-`;
  const rows = await tx.order.findMany({ where: { orderNumber: { startsWith: prefix } }, select: { orderNumber: true } });
  const last = rows.reduce((max, r) => {
    const suffix = r.orderNumber.slice(prefix.length);
    return /^\d+$/.test(suffix) ? Math.max(max, Number(suffix)) : max;
  }, 0);
  return `${prefix}${String(last + 1).padStart(4, "0")}`;
}

/** The recorded order holds what arrived, at the paper's price when it is believable. */
async function writeLines(tx: Tx, d: Delivery, orderId: string, read: PaperRead) {
  const key = (l: { productId: string | null; productPackageId: string | null }) => `${l.productId}|${l.productPackageId ?? ""}`;
  const prices = await tx.supplierProduct.findMany({
    where: { supplierId: d.supplierId!, isActive: true, price: { gt: 0 }, productId: { in: d.items.map((i) => i.productId) } },
    select: { productId: true, productPackageId: true, price: true },
  });
  const listed = new Map(prices.map((p) => [key(p), Number(p.price)]));
  const printed = new Map(read.lines.flatMap((l) => (l.state === "linked" && l.unitPrice ? [[key(l), l.unitPrice] as const] : [])));
  const lines = new Map<string, { productId: string; productPackageId: string | null; quantity: number }>();
  for (const i of d.items) {
    const line = lines.get(key(i)) ?? { productId: i.productId, productPackageId: i.productPackageId, quantity: 0 };
    lines.set(key(i), { ...line, quantity: line.quantity + Number(i.receivedQty) });
  }
  const rows = [...lines].map(([k, l]) => {
    const list = listed.get(k);
    const paper = printed.get(k);
    // Far from our price list is more likely a misread, or another pack's price.
    const unitPrice = paper && (!list || (paper >= list * 0.55 && paper <= list * 1.8)) ? paper : (list ?? 0);
    return { orderId, ...l, unitPrice, totalPrice: round(l.quantity * unitPrice, 2) };
  });
  await tx.orderItem.deleteMany({ where: { orderId } });
  await tx.orderItem.createMany({ data: rows });
  const total = read.total ?? round(rows.reduce((sum, r) => sum + r.totalPrice, 0), 2);
  await tx.order.update({ where: { id: orderId }, data: { totalAmount: total } });
}

/** Put this delivery on a real order: what was ordered against what came, the order's status, and its bill. */
async function receiveOn(tx: Tx, d: Delivery, orderId: string, read: PaperRead) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      items: { select: { productId: true, productPackageId: true, quantity: true, productPackage: { select: { conversionFactor: true } } } },
      receivings: { where: { id: { not: d.id } }, select: { items: { select: { productId: true, productPackageId: true, orderedQty: true, productPackage: { select: { conversionFactor: true } } } } } },
    },
  });
  await tx.receiving.update({ where: { id: d.id }, data: { orderId } });
  for (const i of d.items) {
    const line = poLineFor(order.items, i);
    if (!line) continue;
    const orderedQty = round(orderedOnLine(order.items, line, [...order.receivings.flatMap((r) => r.items), ...d.items]) / packFactor(i.productPackage), 6);
    await tx.receivingItem.update({ where: { id: i.id }, data: { orderedQty } });
  }
  const { total, stillToCome } = await reconcilePoReceipts(tx, orderId);
  await tx.receiving.update({ where: { id: d.id }, data: { status: stillToCome ? "PARTIAL" : "COMPLETE" } });
  await updateBill(tx, d, orderId, read, total);
}

/** The bill still waiting for the supplier's invoice follows the order, and takes the invoice's details when this paper is one. */
async function updateBill(tx: Tx, d: Delivery, orderId: string, read: PaperRead, total: number) {
  // The supplier's own bill is here already; linkBill puts it on the order.
  if (d.invoiceId) return;
  const bill = await tx.invoice.findFirst({
    where: { orderId }, orderBy: { createdAt: "desc" },
    select: { id: true, invoiceNumber: true, dueDate: true, status: true, photos: true },
  });
  const use = paperUse(read.paper ?? "DO", bill?.invoiceNumber ?? "INV-");
  const waiting = !bill || isWaitingForInvoice(bill);
  const taken = read.documentNumber ? await tx.invoice.findFirst({ where: { supplierId: d.supplierId, invoiceNumber: read.documentNumber }, select: { id: true } }) : null;
  const filled: Prisma.InvoiceUncheckedUpdateInput = {};
  if (waiting && use.read && read.documentNumber && !taken) {
    filled.invoiceNumber = read.documentNumber;
    if (read.documentDate) filled.issueDate = new Date(`${read.documentDate}T00:00:00.000Z`);
    if (read.total) filled.amount = read.total;
    filled.aiPrefilledAt = new Date();
    filled.aiPrefilledFields = JSON.stringify(Object.keys(filled).filter((k) => !k.startsWith("ai")));
  }
  const amount = Number(filled.amount ?? total);
  const money = { amount, depositAmount: await usualDeposit(tx, d.supplierId, amount) };
  const photos = use.attach ? d.invoicePhotos : [];
  if (bill) {
    const newPhotos = photos.filter((p) => !bill.photos.includes(p));
    await tx.invoice.update({ where: { id: bill.id }, data: { ...(waiting ? { ...money, ...filled } : {}), ...(newPhotos.length ? { photos: { push: newPhotos } } : {}) } });
    return;
  }
  const created = await tx.invoice.create({
    data: { invoiceNumber: await nextPlaceholderNumber(tx, d.outlet.code), orderId, outletId: d.outletId, supplierId: d.supplierId, ...money, status: "PENDING", photos },
    select: { id: true },
  });
  if (Object.keys(filled).length) await tx.invoice.update({ where: { id: created.id }, data: filled });
}

/** Once a delivery has both, its bill belongs to its order, so a purchase is counted once. */
export async function linkBill(tx: Tx, receivingId: string) {
  const d = await tx.receiving.findUniqueOrThrow({
    where: { id: receivingId },
    select: {
      orderId: true, order: { select: { clientRequestId: true } },
      invoice: { select: { id: true, orderId: true, paymentType: true, invoiceNumber: true, supplierId: true, outletId: true, amount: true, issueDate: true } },
    },
  });
  const { order, invoice } = d;
  if (!d.orderId || !order || !invoice || invoice.orderId) return;
  if (invoice.paymentType === "STAFF_CLAIM") {
    // The claim is the record of this purchase, so ours goes.
    if (!isDeliveryOrder(order.clientRequestId)) return;
    await tx.receiving.update({ where: { id: receivingId }, data: { orderId: null } });
    await tx.order.update({ where: { id: d.orderId }, data: { status: "CANCELLED", notes: "Recorded from a delivery photo, then replaced by the staff claim for it." } });
    return;
  }
  await tx.invoice.update({ where: { id: invoice.id }, data: { orderId: d.orderId } });
  if (!isDeliveryOrder(order.clientRequestId)) {
    await supersedePlaceholders(tx, { id: invoice.id, invoiceNumber: invoice.invoiceNumber, supplierId: invoice.supplierId, outletId: invoice.outletId, amount: Number(invoice.amount), issueDate: invoice.issueDate });
  }
}
