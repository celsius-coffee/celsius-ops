import type { Prisma } from "@prisma/client";

/**
 * What a purchase order looks like after its deliveries so far. One copy, used
 * by the staff app's receiving and Office's, so they can't drift apart.
 */
export type PoLine = { id: string; productId: string; productPackageId: string | null; factor: number; quantity: number; unitPrice: number };
export type ReceivedLine = { productId: string; productPackageId: string | null; factor: number; orderedQty: number | null; receivedQty: number };

const round = (n: number, dp: number) => Number(n.toFixed(dp));

/** The PO line a delivered item belongs to: same package, or the only line for that item. */
export function poLineFor<L extends { productId: string; productPackageId: string | null }>(lines: L[], item: { productId: string; productPackageId: string | null }): L | null {
  const same = lines.filter((l) => l.productId === item.productId);
  return same.find((l) => l.productPackageId === item.productPackageId) ?? (same.length === 1 ? same[0] : null);
}

/**
 * Each PO line at the quantity received so far (a line nobody has counted yet
 * keeps its ordered quantity), and whether anything is still to come. The
 * target is the highest ordered quantity saved on the deliveries, because the
 * PO's own quantity is overwritten by the first one.
 */
export function poAfterReceipts(lines: PoLine[], received: ReceivedLine[], deliveryCharge: number) {
  const got = new Map<string, { qty: number; ordered: number }>();
  for (const r of received) {
    const line = poLineFor(lines, r);
    if (!line) continue;
    const toLine = r.factor / line.factor;
    const sum = got.get(line.id) ?? { qty: 0, ordered: 0 };
    got.set(line.id, { qty: round(sum.qty + r.receivedQty * toLine, 6), ordered: Math.max(sum.ordered, round((r.orderedQty ?? 0) * toLine, 6)) });
  }
  const after = lines.map((l) => {
    const g = got.get(l.id);
    const quantity = g ? g.qty : l.quantity;
    return { id: l.id, quantity, totalPrice: round(quantity * l.unitPrice, 2), changed: !!g && g.qty !== l.quantity, open: g ? g.qty < g.ordered : l.quantity > 0 };
  });
  return {
    lines: after,
    total: round(after.reduce((s, l) => s + l.totalPrice, 0) + deliveryCharge, 2),
    stillToCome: after.some((l) => l.open),
  };
}

/**
 * What was ordered on a PO line, in base units. Receiving overwrites the line's
 * own quantity, so once something came in, the deliveries hold the target.
 */
export function orderedOnLine<L extends { productId: string; productPackageId: string | null; quantity: unknown; productPackage: Pack }>(
  lines: L[],
  line: L,
  received: { productId: string; productPackageId: string | null; orderedQty: unknown; productPackage: Pack }[],
): number {
  const saved = received.filter((r) => r.orderedQty !== null && poLineFor(lines, r) === line).map((r) => Number(r.orderedQty) * packFactor(r.productPackage));
  return saved.length ? Math.max(...saved) : Number(line.quantity) * packFactor(line.productPackage);
}
type Pack = { conversionFactor: unknown } | null;
export const packFactor = (p: Pack) => Number(p?.conversionFactor ?? 1) || 1;

/** Bring the PO in line with everything received against it. Call with the order row locked. */
export async function reconcilePoReceipts(tx: Prisma.TransactionClient, orderId: string): Promise<{ total: number; stillToCome: boolean }> {
  const pkg = { select: { conversionFactor: true } } as const;
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      deliveryCharge: true,
      items: { select: { id: true, productId: true, productPackageId: true, quantity: true, unitPrice: true, productPackage: pkg } },
      receivings: { select: { items: { select: { productId: true, productPackageId: true, orderedQty: true, receivedQty: true, productPackage: pkg } } } },
    },
  });
  const factor = (p: { conversionFactor: Prisma.Decimal } | null) => Number(p?.conversionFactor ?? 1) || 1;
  const after = poAfterReceipts(
    order.items.map((i) => ({ ...i, factor: factor(i.productPackage), quantity: Number(i.quantity), unitPrice: Number(i.unitPrice) })),
    order.receivings.flatMap((r) => r.items).map((i) => ({ ...i, factor: factor(i.productPackage), orderedQty: i.orderedQty == null ? null : Number(i.orderedQty), receivedQty: Number(i.receivedQty) })),
    Number(order.deliveryCharge ?? 0),
  );
  for (const l of after.lines) {
    if (l.changed) await tx.orderItem.update({ where: { id: l.id }, data: { quantity: l.quantity, totalPrice: l.totalPrice } });
  }
  await tx.order.update({ where: { id: orderId }, data: { totalAmount: after.total, status: after.stillToCome ? "PARTIALLY_RECEIVED" : "COMPLETED" } });
  return { total: after.total, stillToCome: after.stillToCome };
}

/** The supplier's usual deposit on this amount, or null when it takes none. */
export async function usualDeposit(tx: Prisma.TransactionClient, supplierId: string | null, amount: number): Promise<number | null> {
  if (!supplierId || !(amount > 0)) return null;
  const s = await tx.supplier.findUnique({ where: { id: supplierId }, select: { depositPercent: true } });
  return s?.depositPercent ? round((amount * s.depositPercent) / 100, 2) : null;
}
