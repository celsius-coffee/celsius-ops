// What the Stock controller (@celsius/agents stock-controller/load.ts) reads
// from Office: prices per base unit (the P&L's own costing, cheapest active
// supplier price) and what the recipes say each outlet's sales used (the
// consumption engine, in shadow: it computes and writes nothing).
import type { StockReads } from "@celsius/agents/src/stock-controller/load";
import { prisma } from "@/lib/prisma";
import { costPerBaseUnit } from "@/lib/finance/reports/pnl-sourced";
import { postOutletConsumption } from "@/lib/inventory/consumption-post";
import { mytDayWindow } from "@/lib/inventory/consumption";

const addDay = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
/** A count compares at most this many days of recipe use; older gaps are left to the next count. */
const MAX_DAYS = 45;

export function stockReads(): StockReads {
  let cost: ReturnType<typeof costPerBaseUnit> | null = null;
  return {
    cost: () => (cost ??= costPerBaseUnit()),
    async recipeUse(outletId, fromDay, toDay) {
      const out = new Map<string, number>();
      const o = await prisma.outlet.findUnique({ where: { id: outletId }, select: { name: true, loyaltyOutletId: true, pickupStoreId: true } });
      if (!o) return out;
      let n = 0;
      for (let d = fromDay; d < toDay && n < MAX_DAYS; d = addDay(d), n++) {
        const { startUtc, endUtc } = mytDayWindow(d);
        const r = await postOutletConsumption({
          outletId, outletName: o.name, loyaltyOutletId: o.loyaltyOutletId, pickupStoreId: o.pickupStoreId,
          date: d, dayStartUtc: startUtc, dayEndUtc: endUtc, live: false,
        }).catch(() => null);
        for (const l of r?.lines ?? []) out.set(l.productId, (out.get(l.productId) ?? 0) + l.quantity);
      }
      return out;
    },
  };
}
