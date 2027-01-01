// The Analyst's jobs on the runtime (docs/agents/analyst/birth-kit.md § 2):
//   A1  daily 6 AM MYT: the morning brief, one card
import type { PrismaClient } from "@prisma/client";
import type { ForecastSales } from "../forecaster/load";
import type { JobDef } from "../core/run";
import { addDays, mytDay, mytHour, mytStart } from "../core/time";
import { trustedForecast } from "../links";
import { briefProposal, median, verifyBrief, type OutletDay, type Waiting } from "./brief";

type Ctx = { db: PrismaClient; sales?: ForecastSales; names?: Record<string, string> };

async function dayTotals(sales: ForecastSales, outletId: string, day: string) {
  const from = mytStart(day);
  const rows = await sales.sales(outletId, from, new Date(from.getTime() + 86_400_000 - 1));
  return { sales: rows.reduce((a, r) => a + r.total, 0), orders: rows.reduce((a, r) => a + r.units, 0) };
}

/** Open cards by agent: how many, how many urgent, the urgent titles. */
export async function loadWaiting(db: Pick<PrismaClient, "$queryRawUnsafe">, names: Record<string, string> = {}): Promise<Waiting[]> {
  const rows = await db.$queryRawUnsafe<{ agent: string; open: number; urgent: number; top: string[] | null }[]>(
    `select agent, count(*)::int as open,
            count(*) filter (where body->>'attention' = 'danger')::int as urgent,
            (array_agg(body->>'title' order by created_at) filter (where body->>'attention' = 'danger'))[1:3] as top
       from agent_proposal where status = 'open' and agent <> 'analyst' group by agent`).catch(() => []);
  return rows.map((r) => ({ agent: names[r.agent] ?? r.agent, open: r.open, urgent: r.urgent, top: r.top ?? [] }));
}

export const A1_JOB: JobDef<Ctx> = {
  agent: "analyst", id: "A1",
  verify: verifyBrief,
  due: (now) => mytHour(now) === 6,
  run: async ({ db, sales, names }, now) => {
    if (!sales) return { proposals: [], status: "failed", issues: ["The runner gave the Analyst no sales to read."], note: "Needs Office's sales" };
    const today = mytDay(now), day = addDays(today, -1);
    const outlets = await sales.outlets();
    const forecast = await trustedForecast(db, 1, now);
    const rows: OutletDay[] = [];
    for (const o of outlets) {
      const [y, ...past] = await Promise.all([day, ...[7, 14, 21, 28].map((d) => addDays(day, -d))].map((d) => dayTotals(sales, o.id, d)));
      const traded = past.filter((p) => p.sales > 0);
      rows.push({
        outlet: o.name, sales: y.sales, orders: y.orders,
        usualSales: traded.length >= 2 ? median(traded.map((p) => p.sales)) : null,
        usualOrders: traded.length >= 2 ? median(traded.map((p) => p.orders)) : null,
        expectedToday: forecast.get(o.id)?.find((e) => e.date === today)?.orders,
      });
    }
    const waiting = await loadWaiting(db, names);
    const p = briefProposal(day, today, rows, waiting, outlets.length);
    return { proposals: [p], items: rows.length, note: p.summary };
  },
};

export const ANALYST_JOBS = [A1_JOB];
