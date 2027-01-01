// What the Buyer agent suggests ordering (job B7), worked out from rows already
// loaded, so it can be tested without a database. buyer-suggestions.ts loads the
// rows and writes the drafts.
//
// Stock figures are only as good as the last count, and most outlets don't count
// everything. So an item is suggested only when all of these hold:
//   - a finished count covered it at that outlet in the last 8 days;
//   - stock is at or below its reorder point;
//   - that outlet bought it in the last 90 days, and it goes to that supplier in
//     that pack, not to whoever is cheapest on paper;
//   - no order for it is still on its way.
//
// Where two items do the same job, PREFERRED says which one to order.
import { moveWords } from "@celsius/agents/src/links";
import { boundedReorderQty } from "./order-validation";

const DAY = 86_400_000;
export const COUNT_DAYS = 8;
export const BOUGHT_DAYS = 90;
/** An order this many days past its day no longer counts as on its way: many are never recorded as received. */
export const LATE_DAYS = 7;

/**
 * Order `use`, and `fallback` only when no supplier offers `use`: to switch to
 * the fallback, turn `use` off on its supplier's price list in Office.
 */
export const PREFERRED = [
  // Ammar, 1 Jan 2027: "emborg whipping cream only if the rich cream not available", "by default rich"
  { use: "0a36486a-332a-4d31-85b6-9a12310ee2d1" /* ICEHOT Beverage Foam, Rich's */, fallback: "d5b82c0e-57e8-4e32-a8a1-c9ab5e6d984b" /* Emborg Whipping Cream */ },
];

export type PlanPar = { productId: string; outletId: string; name: string; uom: string; parLevel: number; reorderPoint: number; maxLevel: number | null; avgDailyUsage: number | null; shelfLifeDays: number | null };
export type PlanLine = {
  productId: string; outletId: string; supplierId: string; supplierName: string; packageId: string | null; packSize: number;
  unitPrice: number; status: string; createdAt: Date; deliveryDate: Date | null;
};
export type PlanPrice = { supplierId: string; productId: string; packageId: string | null; price: number; moq: number; supplierName: string; packSize: number };
export type PlanInput = {
  now: Date;
  pars: PlanPar[];
  /** base units on hand, by `${productId}_${outletId}` */
  stock: Map<string, number>;
  /** when a finished count last covered the item, same key */
  counted: Map<string, Date>;
  /** order lines from suppliers we may order from, any order */
  bought: PlanLine[];
  /** lines on orders that are not finished, the Buyer's own untouched drafts left out */
  open: Pick<PlanLine, "productId" | "outletId" | "status" | "createdAt" | "deliveryDate">[];
  /** what suppliers we may order from offer now */
  prices: PlanPrice[];
  /** suggestions a person turned down lately, same key */
  declined: Set<string>;
  /** why the Stock controller doubts a count, same key */
  doubts?: Map<string, string>;
  /** the coming week against a usual one, by outlet, where the Forecaster is trusted (1.1 = 10% more) */
  moves?: Map<string, number>;
};
export type SuggestedLine = { productId: string; packageId: string | null; name: string; quantity: number; unitPrice: number; why: string };
export type SuggestedOrder = { supplierId: string; supplierName: string; outletId: string; lines: SuggestedLine[]; total: number };

const key = (p: { productId: string; outletId: string }) => `${p.productId}_${p.outletId}`;
const day = (d: Date) => d.toLocaleDateString("en-GB", { timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short" });
const amount = (n: number) => n.toLocaleString("en-MY", { maximumFractionDigits: 1 });

/** Whether an unfinished order still covers its items. */
export function onItsWay(o: { status: string; createdAt: Date; deliveryDate: Date | null }, now: Date): boolean {
  if (o.status === "DRAFT" || o.status === "PENDING_APPROVAL") return true;
  const due = o.deliveryDate?.getTime() ?? o.createdAt.getTime() + 7 * DAY;
  return due >= now.getTime() - LATE_DAYS * DAY;
}

export function planOrders(i: PlanInput): SuggestedOrder[] {
  const covered = new Set(i.open.filter((o) => onItsWay(o, i.now)).map(key));
  const last = new Map<string, PlanLine>();
  for (const l of i.bought) {
    if (l.createdAt.getTime() < i.now.getTime() - BOUGHT_DAYS * DAY) continue;
    const cur = last.get(key(l));
    if (!cur || l.createdAt > cur.createdAt) last.set(key(l), l);
  }
  const offered = (productId: string) => i.prices.find((x) => x.productId === productId);
  const orders = new Map<string, SuggestedOrder>();
  for (const p of i.pars) {
    const k = key(p);
    const counted = i.counted.get(k);
    if (PREFERRED.some((x) => x.fallback === p.productId && offered(x.use))) continue;
    // A preferred item needs no recent PO: it is often bought without one.
    const from = last.get(k) ?? (PREFERRED.some((x) => x.use === p.productId) ? offered(p.productId) : undefined);
    const stock = i.stock.get(k);
    if (!from || stock === undefined || !counted || counted.getTime() < i.now.getTime() - COUNT_DAYS * DAY) continue;
    const move = i.moves?.get(p.outletId) ?? 1;
    const reorderAt = p.reorderPoint * move, fillTo = p.parLevel * move;
    if (stock > reorderAt || fillTo <= stock || covered.has(k) || i.declined.has(k)) continue;
    const listed = i.prices.find((x) => x.supplierId === from.supplierId && x.productId === p.productId && x.packageId === from.packageId);
    const unitPrice = listed?.price || ("unitPrice" in from ? from.unitPrice : from.price);
    if (!(unitPrice > 0)) continue;
    const { orderQty } = boundedReorderQty({
      neededBase: fillTo - Math.max(stock, 0),
      conversionFactor: from.packSize,
      moq: listed?.moq ?? 0,
      headroomBase: p.maxLevel != null ? Math.max(p.maxLevel - Math.max(stock, 0), 0) : null,
      shelfUsableBase: p.shelfLifeDays && p.avgDailyUsage ? p.shelfLifeDays * p.avgDailyUsage : null,
    });
    // One pack can hold more than the ceiling; it is still the least they sell.
    const quantity = Math.max(1, orderQty);
    const g = `${from.supplierId}_${p.outletId}`;
    const order = orders.get(g) ?? { supplierId: from.supplierId, supplierName: from.supplierName, outletId: p.outletId, lines: [], total: 0 };
    order.lines.push({
      productId: p.productId, packageId: from.packageId, name: p.name, quantity, unitPrice,
      why: `${amount(stock)} ${p.uom} in stock, counted ${day(counted)}. Reorder at ${amount(reorderAt)}, fill to ${amount(fillTo)}.`
        + (move !== 1 ? ` The Forecaster expects ${moveWords(move)} orders than a usual week.` : "")
        + (i.doubts?.has(k) ? ` ${i.doubts.get(k)}` : ""),
    });
    orders.set(g, order);
  }
  return [...orders.values()].map((o) => ({
    ...o,
    lines: o.lines.sort((a, b) => a.name.localeCompare(b.name)),
    total: Math.round(o.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0) * 100) / 100,
  }));
}
