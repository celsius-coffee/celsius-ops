// The Buyer agent's order suggestions (job B7): one draft PO per supplier and
// outlet, waiting under "To approve". It never approves or sends. Each run
// refreshes the drafts it wrote that nobody has touched and removes the ones no
// longer needed; a draft a person changed, or started, is left alone and no
// second one is added beside it.
import { randomUUID } from "node:crypto";
import type { OrderStatus } from "@celsius/db";
import { countDoubt, proposalsByKey, stockController, weekMoves } from "@celsius/agents";
import { forecastSales } from "@/lib/agents/forecast-sales";
import { prisma } from "@/lib/prisma";
import { nextOrderNumberBase } from "./order-number";
import { BUYER_TAG, isBuyerDraft } from "./buyer-order-tag";
import { BOUGHT_DAYS, COUNT_DAYS, planOrders, type SuggestedOrder } from "./buyer-plan";

const DAY = 86_400_000;
/** Not suppliers we order from: our own prep kitchen, and one-off buys. */
const NOT_SUPPLIERS = ["Central Preparation", "Ad-hoc Purchase"];
/** A suggestion someone deleted is not made again for this long. */
const DECLINED_DAYS = 3;
const UNFINISHED: OrderStatus[] = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT", "CONFIRMED", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED"];
const ORDERED: OrderStatus[] = ["APPROVED", "SENT", "CONFIRMED", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED", "COMPLETED"];

export async function loadPlan(now: Date): Promise<SuggestedOrder[]> {
  const orderFields = { status: true, createdAt: true, deliveryDate: true, outletId: true, clientRequestId: true, supplier: { select: { id: true, name: true } } } as const;
  const [pars, stock, counts, bought, open, prices, declined] = await Promise.all([
    prisma.parLevel.findMany({
      where: { product: { isActive: true }, outlet: { status: "ACTIVE" } },
      select: { productId: true, outletId: true, parLevel: true, reorderPoint: true, maxLevel: true, avgDailyUsage: true, product: { select: { name: true, baseUom: true, shelfLifeDays: true } } },
    }),
    prisma.stockBalance.groupBy({ by: ["productId", "outletId"], _sum: { quantity: true } }),
    prisma.stockCountItem.findMany({
      where: { countedQty: { not: null }, stockCount: { status: { in: ["SUBMITTED", "REVIEWED"] }, countDate: { gte: new Date(now.getTime() - COUNT_DAYS * DAY) } } },
      select: { productId: true, stockCount: { select: { id: true, outletId: true, countDate: true } } },
    }),
    prisma.orderItem.findMany({
      where: { order: { orderType: "PURCHASE_ORDER", status: { in: ORDERED }, createdAt: { gte: new Date(now.getTime() - BOUGHT_DAYS * DAY) }, supplier: { status: "ACTIVE", name: { notIn: NOT_SUPPLIERS } } } },
      select: { productId: true, productPackageId: true, unitPrice: true, productPackage: { select: { conversionFactor: true } }, order: { select: orderFields } },
    }),
    prisma.orderItem.findMany({ where: { order: { orderType: "PURCHASE_ORDER", status: { in: UNFINISHED } } }, select: { productId: true, order: { select: orderFields } } }),
    prisma.supplierProduct.findMany({
      where: { isActive: true, price: { gt: 0 }, product: { isActive: true }, supplier: { status: "ACTIVE", name: { notIn: NOT_SUPPLIERS } } },
      select: { supplierId: true, productId: true, productPackageId: true, price: true, moq: true, supplier: { select: { name: true } }, productPackage: { select: { conversionFactor: true } } },
      orderBy: { price: "asc" },
    }),
    prisma.orderItem.findMany({
      where: { order: { status: "CANCELLED", clientRequestId: { startsWith: "buyer" }, updatedAt: { gte: new Date(now.getTime() - DECLINED_DAYS * DAY) } } },
      select: { productId: true, order: { select: { outletId: true } } },
    }),
  ]);
  const counted = new Map<string, Date>();
  const lastCount = new Map<string, string>();
  for (const c of counts) {
    const k = `${c.productId}_${c.stockCount.outletId}`;
    const cur = counted.get(k);
    if (cur && c.stockCount.countDate <= cur) continue;
    counted.set(k, c.stockCount.countDate);
    lastCount.set(k, c.stockCount.id);
  }
  // what the Stock controller said about those counts, unless a person already checked it, and the Forecaster's week
  const [checks, moves] = await Promise.all([
    proposalsByKey(prisma, [...new Set(lastCount.values())].map(stockController.COUNT_KEY)),
    weekMoves(prisma, forecastSales(), now),
  ]);
  const doubts = new Map<string, string>();
  for (const [k, countId] of lastCount) {
    const card = checks?.get(stockController.COUNT_KEY(countId));
    const why = card && card.status !== "decided" ? countDoubt(card.payload, k.split("_")[0]) : null;
    if (why) doubts.set(k, why);
  }
  const num = (v: unknown) => (v == null ? null : Number(v));
  return planOrders({
    now, doubts, moves,
    pars: pars.map((p) => ({
      productId: p.productId, outletId: p.outletId, name: p.product.name, uom: p.product.baseUom, shelfLifeDays: p.product.shelfLifeDays,
      parLevel: Number(p.parLevel), reorderPoint: Number(p.reorderPoint), maxLevel: num(p.maxLevel), avgDailyUsage: num(p.avgDailyUsage),
    })),
    stock: new Map(stock.map((s) => [`${s.productId}_${s.outletId}`, Number(s._sum.quantity ?? 0)])),
    counted,
    bought: bought.flatMap((l) => (l.order.supplier ? [{
      productId: l.productId, outletId: l.order.outletId, supplierId: l.order.supplier.id, supplierName: l.order.supplier.name,
      packageId: l.productPackageId, packSize: Number(l.productPackage?.conversionFactor ?? 1) || 1, unitPrice: Number(l.unitPrice),
      status: l.order.status, createdAt: l.order.createdAt, deliveryDate: l.order.deliveryDate,
    }] : [])),
    open: open.filter((l) => !(l.order.status === "DRAFT" && isBuyerDraft(l.order.clientRequestId))).map((l) => ({
      productId: l.productId, outletId: l.order.outletId, status: l.order.status, createdAt: l.order.createdAt, deliveryDate: l.order.deliveryDate,
    })),
    prices: prices.map((p) => ({ supplierId: p.supplierId, productId: p.productId, packageId: p.productPackageId, price: Number(p.price), moq: Number(p.moq ?? 0), supplierName: p.supplier.name, packSize: Number(p.productPackage?.conversionFactor ?? 1) || 1 })),
    declined: new Set(declined.map((d) => `${d.productId}_${d.order.outletId}`)),
  });
}

const lineRows = (o: SuggestedOrder) => o.lines.map((l) => ({
  productId: l.productId, productPackageId: l.packageId, quantity: l.quantity, unitPrice: l.unitPrice,
  totalPrice: Math.round(l.quantity * l.unitPrice * 100) / 100, notes: l.why,
}));

type Written = "new" | "refreshed" | "skipped";

/** Write one suggestion. The lock keeps two runs from drafting the same order twice. */
async function writeOrder(o: SuggestedOrder, outletCode: string, createdById: string): Promise<Written> {
  for (let attempt = 0; ; attempt++) {
    const { prefix, lastNum } = await nextOrderNumberBase(outletCode);
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`select pg_advisory_xact_lock(hashtext(${`buyer-order:${o.supplierId}:${o.outletId}`}))`;
        const drafts = await tx.order.findMany({
          where: { orderType: "PURCHASE_ORDER", supplierId: o.supplierId, outletId: o.outletId, status: { in: ["DRAFT", "PENDING_APPROVAL"] } },
          select: { id: true, status: true, clientRequestId: true },
        });
        const own = drafts.find((d) => d.status === "DRAFT" && isBuyerDraft(d.clientRequestId));
        if (drafts.some((d) => d !== own)) return "skipped";
        if (!own) {
          await tx.order.create({
            data: {
              orderNumber: `${prefix}${String(lastNum + 1 + attempt).padStart(4, "0")}`, orderType: "PURCHASE_ORDER", status: "DRAFT",
              outletId: o.outletId, supplierId: o.supplierId, totalAmount: o.total, createdById, clientRequestId: BUYER_TAG + randomUUID(),
              items: { create: lineRows(o) },
            },
          });
          return "new";
        }
        // Still untouched at the moment of writing, or it is a person's now.
        const { count } = await tx.order.updateMany({ where: { id: own.id, status: "DRAFT", clientRequestId: own.clientRequestId }, data: { totalAmount: o.total } });
        if (!count) return "skipped";
        await tx.orderItem.deleteMany({ where: { orderId: own.id } });
        await tx.orderItem.createMany({ data: lineRows(o).map((l) => ({ ...l, orderId: own.id })) });
        return "refreshed";
      });
    } catch (e) {
      // someone else took the order number
      if ((e as { code?: string }).code !== "P2002" || attempt >= 4) throw e;
    }
  }
}

export async function suggestOrders(now = new Date()): Promise<{ items: number; note: string; issues: string[] }> {
  const plan = await loadPlan(now);
  const [owner, outlets, mine] = await Promise.all([
    // a PO needs a user on it; screens say "Suggested by the Buyer agent" instead
    prisma.user.findFirst({ where: { role: "OWNER", status: "ACTIVE" }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    prisma.outlet.findMany({ select: { id: true, code: true } }),
    prisma.order.findMany({ where: { status: "DRAFT", clientRequestId: { startsWith: BUYER_TAG } }, select: { id: true, supplierId: true, outletId: true, clientRequestId: true } }),
  ]);
  if (!owner) throw new Error("no active owner to put on the drafts");
  const code = new Map(outlets.map((o) => [o.id, o.code]));
  const wanted = new Set(plan.map((o) => `${o.supplierId}_${o.outletId}`));
  const n = { new: 0, refreshed: 0, skipped: 0, removed: 0 };
  const issues: string[] = [];
  for (const m of mine) {
    if (wanted.has(`${m.supplierId}_${m.outletId}`)) continue;
    n.removed += (await prisma.order.deleteMany({ where: { id: m.id, status: "DRAFT", clientRequestId: m.clientRequestId } })).count;
  }
  for (const o of plan) {
    try {
      n[await writeOrder(o, code.get(o.outletId)!, owner.id)]++;
    } catch (e) {
      console.error(`[buyer B7] ${o.supplierName}:`, (e as Error)?.message ?? e);
      issues.push(`the order to ${o.supplierName} was not written`);
    }
  }
  const waiting = n.new + n.refreshed;
  const note = [
    waiting ? `${waiting} suggested ${waiting === 1 ? "order waits" : "orders wait"} for approval (${n.new} new)` : "Nothing to suggest",
    n.skipped && `${n.skipped} left out: a draft to that supplier is already open`,
    n.removed && `${n.removed} removed: no longer needed`,
  ].filter(Boolean).join(". ");
  return { items: plan.reduce((s, o) => s + o.lines.length, 0), note, issues };
}
