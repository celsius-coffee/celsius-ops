// Counting a delivery the system matched to an order. The goods on the paper are
// in stock already, so the count only corrects the difference. Staff never see
// what the paper or the order says; the Office settles the differences.

import {
  isWaitingForCount, isWaitingForInvoice, moveStock, orderedOnLine, packFactor, poLineFor, reconcilePoReceipts, usualDeposit,
  type PaperRead, type Prisma,
} from "@celsius/db";

const pack = { select: { packageLabel: true, conversionFactor: true } } as const;
const receivedItem = { id: true, productId: true, productPackageId: true, orderedQty: true, receivedQty: true, productPackage: pack } as const;

const select = {
  id: true, outletId: true, supplierId: true, orderId: true, receivedAt: true, paperRead: true,
  supplier: { select: { name: true } },
  items: { select: receivedItem },
  order: {
    select: {
      orderNumber: true, clientRequestId: true, approvedById: true,
      items: { select: { id: true, productId: true, productPackageId: true, quantity: true, product: { select: { name: true, sku: true, baseUom: true } }, productPackage: pack } },
      receivings: { select: { id: true, items: { select: receivedItem } } },
    },
  },
} satisfies Prisma.ReceivingSelect;

export const loadDelivery = (tx: Prisma.TransactionClient, id: string) => tx.receiving.findUnique({ where: { id }, select });
type Delivery = NonNullable<Awaited<ReturnType<typeof loadDelivery>>>;

const round = (n: number) => Number(n.toFixed(6));
const base = (i: { receivedQty: unknown; productPackage: { conversionFactor: unknown } | null }) => Number(i.receivedQty) * packFactor(i.productPackage);

/** The order lines this delivery can bring, in base units. */
function linesToCount(d: Delivery) {
  const order = d.order;
  if (!order) return [];
  const all = order.receivings.flatMap((r) => r.items);
  return order.items
    .map((line) => {
      const onLine = (i: { productId: string; productPackageId: string | null }) => poLineFor(order.items, i) === line;
      const mine = d.items.filter(onLine);
      const ordered = orderedOnLine(order.items, line, all);
      const earlier = order.receivings.filter((r) => r.id !== d.id).flatMap((r) => r.items).filter(onLine).reduce((s, i) => s + base(i), 0);
      return { line, mine, ordered, expected: ordered - earlier, onPaper: mine.reduce((s, i) => s + base(i), 0) };
    })
    .filter((l) => l.mine.length > 0 || l.expected > 0);
}

const canCount = (d: Delivery, user: { id: string; isAdmin: boolean }) => isWaitingForCount(d) && (user.isAdmin || d.order?.approvedById !== user.id);

/** What the staff app shows after a photo is saved. */
export function deliveryState(d: Delivery, user: { id: string; isAdmin: boolean }) {
  const read = d.paperRead as unknown as PaperRead | null;
  const supplier = d.supplier?.name ?? read?.supplierName ?? null;
  if (!read) return { state: "reading" as const };
  if (read.status === "failed") return { state: "unread" as const };
  if (read.question?.hold === "delivery" || read.orderQuestion || !d.supplierId) return { state: "office" as const, supplier };
  if (canCount(d, user)) {
    return {
      state: "count" as const, supplier, orderNumber: d.order!.orderNumber,
      items: linesToCount(d).map(({ line }) => ({ id: line.id, product: line.product.name, sku: line.product.sku, uom: line.productPackage?.packageLabel ?? line.product.baseUom })),
    };
  }
  return { state: "done" as const, supplier, items: d.items.length, openLines: read.lines.filter((l) => l.state === "open").length };
}

export type Count = { id: string; quantity: number; expiryDate: string | null };

/** Save the count. Returns why it can't be saved, or null. */
export async function saveCount(tx: Prisma.TransactionClient, id: string, counts: Count[], user: { id: string; isAdmin: boolean }): Promise<string | null> {
  const row = await tx.receiving.findUnique({ where: { id }, select: { outletId: true } });
  if (!row) return "Delivery not found.";
  // The lock Office takes while it reads a photo or links a line.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('deliveries:' || ${row.outletId}::text, 0))`;
  const orderId = (await tx.receiving.findUniqueOrThrow({ where: { id }, select: { orderId: true } })).orderId;
  if (orderId) await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const d = (await loadDelivery(tx, id))!;
  const read = d.paperRead as unknown as PaperRead | null;
  if (read?.countedAt) return "This delivery is already counted.";
  if (!canCount(d, user) || !read || !orderId) return "This delivery can't be counted here anymore. Tell the office if something is missing.";

  const lines = linesToCount(d);
  const countOf = new Map(counts.map((c) => [c.id, c]));
  if (lines.some((l) => !countOf.has(l.line.id))) return "Count every item.";

  const moves: { productId: string; quantity: number }[] = [];
  for (const { line, mine, ordered, expected, onPaper } of lines) {
    const count = countOf.get(line.id)!;
    const factor = packFactor(line.productPackage);
    const counted = count.quantity * factor;
    moves.push({ productId: line.productId, quantity: round(counted - onPaper) });
    const off = (a: number, b: number) => Math.abs(a - b) > 1e-6;
    await tx.receivingItem.deleteMany({ where: { id: { in: mine.map((i) => i.id) } } });
    await tx.receivingItem.create({
      data: {
        receivingId: d.id, productId: line.productId, productPackageId: line.productPackageId,
        orderedQty: round(ordered / factor), receivedQty: count.quantity,
        expiryDate: count.expiryDate ? new Date(count.expiryDate) : null,
        discrepancyReason: off(counted, onPaper) ? `Paper shows ${round(onPaper / factor)}, counted ${count.quantity}` : off(counted, expected) ? "Quantity mismatch" : null,
      },
    });
  }

  // A stock count submitted since then already has what was really on the shelf.
  const inCount = await tx.stockCountItem.findMany({
    where: { productId: { in: moves.map((m) => m.productId) }, countedQty: { not: null }, stockCount: { outletId: d.outletId, status: { in: ["SUBMITTED", "REVIEWED"] }, countDate: { gt: d.receivedAt } } },
    select: { productId: true },
  });
  const settled = new Set(inCount.map((c) => c.productId));
  await moveStock(tx, d.outletId, moves.filter((m) => !settled.has(m.productId)), { reason: "RECEIVED", refType: "Receiving", refId: d.id, actorId: user.id, note: "Counted against the order" });

  const { total, stillToCome } = await reconcilePoReceipts(tx, orderId);
  const next: PaperRead = { ...read, countedAt: new Date().toISOString() };
  await tx.receiving.update({ where: { id: d.id }, data: { status: stillToCome ? "PARTIAL" : "COMPLETE", paperRead: next as unknown as Prisma.InputJsonValue } });

  // The bill still waiting for the supplier's invoice follows what arrived.
  const bill = await tx.invoice.findFirst({ where: { orderId }, orderBy: { createdAt: "desc" }, select: { id: true, invoiceNumber: true, dueDate: true, status: true } });
  if (bill && isWaitingForInvoice(bill)) await tx.invoice.update({ where: { id: bill.id }, data: { amount: total, depositAmount: await usualDeposit(tx, d.supplierId, total) } });
  return null;
}
