// The Kitchen planner's jobs on the runtime (docs/agents/kitchen-planner/birth-kit.md § 2):
//   K1  daily 7 AM MYT: today's prep list per outlet, from the same weekday's recipe use over the last 4 weeks,
//       moved by the Forecaster's orders for today where its numbers are trusted (../links.ts)
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "../core/run";
import type { StockReads } from "../stock-controller/load";
import type { ForecastSales } from "../forecaster/load";
import { addDays, mytDay, mytHour } from "../core/time";
import { moveOf, ordersOn, trustedForecast } from "../links";
import { prepLines, prepProposal, verifyPrep, type PrepExpect, type PrepItem } from "./prep";

type Ctx = { db: PrismaClient; stock?: StockReads; sales?: ForecastSales };

const middle = (ns: number[]) => {
  const xs = [...ns].sort((a, b) => a - b), h = xs.length / 2;
  return xs.length % 2 ? xs[Math.floor(h)] : (xs[h - 1] + xs[h]) / 2;
};

export async function loadPrepItems(db: Pick<PrismaClient, "productRecipe">): Promise<PrepItem[]> {
  const rows = await db.productRecipe.findMany({
    where: { isActive: true, outputProduct: { isActive: true } },
    select: { yieldQuantity: true, yieldUom: true, prepMinutes: true, outputProduct: { select: { id: true, name: true, baseUom: true } } },
  });
  return rows.map((r) => ({
    productId: r.outputProduct.id, name: r.outputProduct.name, baseUom: r.outputProduct.baseUom,
    yieldQty: Number(r.yieldQuantity), yieldUom: r.yieldUom, minutes: r.prepMinutes != null ? Number(r.prepMinutes) : null,
  }));
}

export const K1_JOB: JobDef<Ctx> = {
  agent: "kitchen-planner", id: "K1",
  verify: verifyPrep,
  due: (now) => mytHour(now) === 7,
  run: async ({ db, stock, sales }, now) => {
    if (!stock) return { proposals: [], status: "failed", issues: ["The runner gave the Kitchen planner no recipe use to read."] };
    const items = await loadPrepItems(db);
    if (!items.length) return { proposals: [], items: 0, note: "No prep recipes" };
    const today = mytDay(now);
    const outlets = await db.outlet.findMany({ where: { status: "ACTIVE", type: "OUTLET" }, select: { id: true, name: true } });
    const forecast = await trustedForecast(db, 1, now);
    const proposals = [];
    for (const o of outlets) {
      const days = [7, 14, 21, 28].map((d) => addDays(today, -d));
      const uses = await Promise.all(days.map((d) => stock.recipeUse(o.id, d, addDays(d, 1))));
      const traded = uses.filter((m) => m.size > 0);
      if (traded.length < 2) continue;
      let expect: PrepExpect | undefined;
      const orders = forecast.get(o.id)?.find((e) => e.date === today)?.orders;
      if (orders && sales) {
        const sold = await Promise.all(days.filter((_, i) => uses[i].size > 0).map((d) => ordersOn(sales, o.id, d)));
        expect = { orders, move: moveOf(orders, middle(sold)) };
      }
      const usual = new Map<string, number>();
      for (const it of items) {
        const mid = middle(traded.map((m) => m.get(it.productId) ?? 0)) * (expect?.move ?? 1);
        if (mid > 0) usual.set(it.productId, mid);
      }
      const p = prepProposal(o.id, o.name, today, prepLines(items, usual), traded.length, expect);
      if (p) proposals.push(p);
    }
    return { proposals, items: outlets.length, note: proposals.map((p) => p.title).join(" · ") || "No prep item used at any outlet" };
  },
};

export const KITCHEN_JOBS = [K1_JOB];
