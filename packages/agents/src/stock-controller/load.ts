// The Stock controller's reads (docs/agents/stock-controller/birth-kit.md § Data
// contract). Read only. Prices and recipe use come from Office (StockReads),
// which already works them out for the P&L and the consumption engine.
import type { PrismaClient } from "@prisma/client";
import { addDays, mytDay, mytStart } from "../core/time";
import type { CountInfo, DueLot, ItemMoves, LossRow, OpenTransfer, OutletCounts } from "./checks";

/** RM per base unit (cheapest supplier price) and per package. */
export type CostMaps = { byBase: Map<string, number>; byPackage: Map<string, number> };

/** What Office hands the Stock controller: prices, and what the recipes say an outlet's sales used. */
export type StockReads = {
  cost: () => Promise<CostMaps>;
  /** base units per product the recipes say sales used, for the MYT days [fromDay, toDay) */
  recipeUse: (outletId: string, fromDay: string, toDay: string) => Promise<Map<string, number>>;
};

type Db = PrismaClient;
const DAY = 86_400_000;
const n = (v: unknown) => Number(v ?? 0);
const conv = (p: { conversionFactor: unknown } | null | undefined) => (p && n(p.conversionFactor) > 0 ? n(p.conversionFactor) : 1);
/** Losses that take stock off the shelf. CORRECTION is a count true-up; the consumption engine's own postings are recipe use. */
export const LOSS_TYPES = ["WASTAGE", "BREAKAGE", "EXPIRED", "THEFT", "SPILLAGE", "USED_NOT_RECORDED"] as const;
const AUTO_CONSUMPTION = "auto-consumption:";
const MANAGERS = new Set(["OWNER", "ADMIN", "MANAGER"]);

const addTo = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

/** Counts dated in the last `days`, each with the moves of every item since the outlet's count before it. */
export async function loadCountChecks(db: Db, reads: StockReads, now: Date, days = 3): Promise<{ info: CountInfo; items: ItemMoves[] }[]> {
  const since = new Date(now.getTime() - days * DAY);
  const counts = await db.stockCount.findMany({
    where: { countDate: { gte: since }, status: { in: ["SUBMITTED", "REVIEWED"] } },
    select: {
      id: true, outletId: true, countDate: true, outlet: { select: { name: true } }, countedBy: { select: { name: true } },
      items: { select: { productId: true, countedQty: true, productPackage: { select: { conversionFactor: true } }, product: { select: { name: true, baseUom: true } } } },
    },
  });
  if (!counts.length) return [];
  const cost = await reads.cost();
  const out: { info: CountInfo; items: ItemMoves[] }[] = [];
  for (const c of counts) {
    const prev = await db.stockCount.findFirst({
      where: { outletId: c.outletId, countDate: { lt: c.countDate }, status: { in: ["SUBMITTED", "REVIEWED"] } },
      orderBy: { countDate: "desc" },
      select: { countDate: true, items: { select: { productId: true, countedQty: true, productPackage: { select: { conversionFactor: true } } } } },
    });
    const info: CountInfo = {
      countId: c.id, outletId: c.outletId, outlet: c.outlet.name, countDate: mytDay(c.countDate),
      lastCountDate: prev ? mytDay(prev.countDate) : null, countedBy: c.countedBy.name,
    };
    if (!prev) { out.push({ info, items: [] }); continue; }
    const from = prev.countDate, to = c.countDate;
    const ids = [...new Set(c.items.map((i) => i.productId))];
    const [receivings, tin, tout, adjs, bills, use] = await Promise.all([
      db.receivingItem.findMany({
        where: { productId: { in: ids }, receiving: { outletId: c.outletId, receivedAt: { gt: from, lte: to } } },
        select: { productId: true, receivedQty: true, productPackage: { select: { conversionFactor: true } } },
      }),
      db.stockTransferItem.findMany({
        where: { productId: { in: ids }, transfer: { toOutletId: c.outletId, status: { in: ["RECEIVED", "COMPLETED"] }, receivedAt: { gt: from, lte: to } } },
        select: { productId: true, quantity: true, productPackage: { select: { conversionFactor: true } } },
      }),
      db.stockTransferItem.findMany({
        where: { productId: { in: ids }, transfer: { fromOutletId: c.outletId, status: { notIn: ["DRAFT", "CANCELLED"] }, createdAt: { gt: from, lte: to } } },
        select: { productId: true, quantity: true, productPackage: { select: { conversionFactor: true } } },
      }),
      db.stockAdjustment.findMany({
        where: { outletId: c.outletId, productId: { in: ids }, adjustmentType: { in: [...LOSS_TYPES] }, createdAt: { gt: from, lte: to } },
        select: { productId: true, quantity: true, reason: true },
      }),
      db.invoice.findMany({
        where: {
          outletId: c.outletId, issueDate: { gt: from, lte: to },
          OR: [{ order: { is: { receivings: { none: {} } } } }, { orderId: null, billRef: { not: null }, receivings: { none: {} } }],
        },
        select: { order: { select: { items: { select: { productId: true } } } }, lines: { select: { productId: true } } },
      }),
      reads.recipeUse(c.outletId, mytDay(from), mytDay(to)),
    ]);
    const received = new Map<string, number>(), tIn = new Map<string, number>(), tOut = new Map<string, number>(), losses = new Map<string, number>(), billed = new Map<string, number>();
    for (const r of receivings) addTo(received, r.productId, n(r.receivedQty) * conv(r.productPackage));
    for (const t of tin) addTo(tIn, t.productId, n(t.quantity) * conv(t.productPackage));
    for (const t of tout) addTo(tOut, t.productId, n(t.quantity) * conv(t.productPackage));
    for (const a of adjs) if (!(a.reason ?? "").startsWith(AUTO_CONSUMPTION)) addTo(losses, a.productId, Math.abs(n(a.quantity)));
    for (const b of bills) for (const i of b.order?.items ?? b.lines) if (i.productId) addTo(billed, i.productId, 1);
    const last = new Map<string, number>();
    for (const i of prev.items) if (i.countedQty != null) addTo(last, i.productId, n(i.countedQty) * conv(i.productPackage));
    const counted = new Map<string, { item: string; baseUom: string; qty: number }>();
    for (const i of c.items) {
      if (i.countedQty == null) continue;
      const e = counted.get(i.productId) ?? { item: i.product.name, baseUom: i.product.baseUom, qty: 0 };
      e.qty += n(i.countedQty) * conv(i.productPackage);
      counted.set(i.productId, e);
    }
    const items: ItemMoves[] = [...counted].map(([productId, e]) => ({
      productId, item: e.item, baseUom: e.baseUom, counted: e.qty,
      lastCount: last.has(productId) ? last.get(productId)! : null,
      received: received.get(productId) ?? 0, transfersIn: tIn.get(productId) ?? 0, transfersOut: tOut.get(productId) ?? 0,
      losses: losses.get(productId) ?? 0, recipeUse: use.has(productId) ? use.get(productId)! : null,
      cost: cost.byBase.get(productId) ?? null, billedNotReceived: billed.get(productId) ?? 0,
    }));
    out.push({ info, items });
  }
  return out;
}

/** Each active outlet's count habits over the last 30 days. */
export async function loadCountHabits(db: Db, now: Date): Promise<OutletCounts[]> {
  const since = new Date(now.getTime() - 30 * DAY);
  const outlets = await db.outlet.findMany({ where: { status: "ACTIVE" }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  const out: OutletCounts[] = [];
  for (const o of outlets) {
    const [full, recent, waiting] = await Promise.all([
      db.stockCount.findFirst({ where: { outletId: o.id, frequency: { in: ["WEEKLY", "MONTHLY"] }, status: { in: ["SUBMITTED", "REVIEWED"] } }, orderBy: { countDate: "desc" }, select: { countDate: true } }),
      db.stockCount.findMany({
        where: { outletId: o.id, countDate: { gte: since }, status: { in: ["SUBMITTED", "REVIEWED"] } },
        select: {
          countDate: true, countedById: true, finalizedById: true, countedBy: { select: { name: true } }, finalizedBy: { select: { role: true } },
          items: { select: { countedById: true, countedQty: true, expectedQty: true, varianceReason: true, productPackage: { select: { conversionFactor: true } } } },
        },
      }),
      db.stockCount.count({ where: { outletId: o.id, status: "SUBMITTED", submittedAt: { lt: new Date(now.getTime() - 2 * DAY) } } }),
    ]);
    let lines = 0, of = 0;
    for (const c of recent) for (const i of c.items) {
      if (i.countedQty == null || i.expectedQty == null) continue;
      if (Math.abs(n(i.countedQty) * conv(i.productPackage) - n(i.expectedQty)) < 1e-6) continue;
      of++;
      if (!i.varianceReason) lines++;
    }
    out.push({
      outlet: o.name, lastFull: full ? mytDay(full.countDate) : null,
      alone: recent.filter((c) => c.finalizedById && c.finalizedById === c.countedById && new Set(c.items.map((i) => i.countedById ?? c.countedById)).size <= 1)
        .map((c) => ({ date: mytDay(c.countDate), by: c.countedBy.name })),
      unreviewed: waiting,
      staffFinalised: recent.filter((c) => c.finalizedBy && !MANAGERS.has(c.finalizedBy.role)).length,
      noReason: { lines, of },
    });
  }
  return out;
}

/** Losses recorded in the week from `start` (Monday 00:00 MYT). */
export async function loadLosses(db: Db, reads: StockReads, start: Date): Promise<LossRow[]> {
  const rows = await db.stockAdjustment.findMany({
    where: { adjustmentType: { in: [...LOSS_TYPES] }, createdAt: { gte: start, lt: new Date(start.getTime() + 7 * DAY) } },
    select: { productId: true, adjustmentType: true, quantity: true, costAmount: true, reason: true, photoUrl: true, outlet: { select: { name: true } }, product: { select: { name: true } } },
  });
  const manual = rows.filter((r) => !(r.reason ?? "").startsWith(AUTO_CONSUMPTION));
  const cost = manual.some((r) => r.costAmount == null) ? await reads.cost() : null;
  return manual.map((r) => ({
    outlet: r.outlet.name, type: r.adjustmentType, item: r.product.name, photo: !!r.photoUrl, reason: r.reason,
    rm: r.costAmount != null ? Math.abs(n(r.costAmount)) : Math.abs(n(r.quantity)) * (cost?.byBase.get(r.productId) ?? 0),
  }));
}

/** Transfers made and not yet received at the other end. */
export async function loadOpenTransfers(db: Db, reads: StockReads): Promise<OpenTransfer[]> {
  const rows = await db.stockTransfer.findMany({
    where: { status: { in: ["PENDING_APPROVAL", "PENDING", "APPROVED", "IN_TRANSIT"] } },
    select: {
      id: true, status: true, createdAt: true, fromOutlet: { select: { name: true } }, toOutlet: { select: { name: true } },
      items: { select: { productId: true, productPackageId: true, quantity: true, productPackage: { select: { conversionFactor: true } } } },
    },
  });
  if (!rows.length) return [];
  const cost = await reads.cost();
  return rows.map((t) => {
    let value = 0, priced = true;
    for (const i of t.items) {
      const u = i.productPackageId ? cost.byPackage.get(i.productPackageId) : undefined;
      const b = cost.byBase.get(i.productId);
      if (u != null) value += n(i.quantity) * u;
      else if (b != null) value += n(i.quantity) * conv(i.productPackage) * b;
      else priced = false;
    }
    return { id: t.id, from: t.fromOutlet.name, to: t.toOutlet.name, status: t.status, createdAt: t.createdAt.toISOString(), rm: priced || value > 0 ? value : null, items: t.items.length };
  });
}

/** Deliveries received in the last 60 days whose use-by falls within `ahead` days (or has just passed). */
export async function loadDueLots(db: Db, now: Date, ahead: number): Promise<DueLot[]> {
  const today = mytDay(now);
  const rows = await db.receivingItem.findMany({
    where: {
      expiryDate: { gte: mytStart(addDays(today, -ahead)), lt: mytStart(addDays(today, ahead + 1)) },
      receiving: { receivedAt: { gte: new Date(now.getTime() - 60 * DAY) } },
    },
    select: { receivedQty: true, expiryDate: true, product: { select: { name: true, baseUom: true } }, productPackage: { select: { packageLabel: true } }, receiving: { select: { outletId: true, outlet: { select: { name: true } } } } },
  });
  return rows.map((r) => ({
    outletId: r.receiving.outletId, outlet: r.receiving.outlet.name, item: r.product.name,
    qty: n(r.receivedQty), uom: r.productPackage?.packageLabel ?? r.product.baseUom, expiry: mytDay(r.expiryDate!),
  }));
}
