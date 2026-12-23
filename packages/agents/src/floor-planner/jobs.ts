// The Floor planner's jobs on the runtime (docs/agents/floor-planner/birth-kit.md § 2):
//   FP1  Mondays 9 AM MYT: last week's serving times by outlet and channel, lunch apart, and failed app/QR orders
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "../core/run";
import { lastWeekStart, mytHour, weekKey } from "../core/time";
import { SERVE_TARGET_MIN, serviceProposal, type ServeRow } from "./service";

type Ctx = { db: PrismaClient };
const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const STATS = (done: string, start = "o.created_at") => `
  count(*)::int as orders,
  round((percentile_cont(0.5) within group (order by extract(epoch from (${done} - ${start})) / 60))::numeric, 1)::float as median_min,
  round(100.0 * count(*) filter (where ${done} - ${start} > interval '${SERVE_TARGET_MIN} minutes') / count(*))::int as over_pct,
  round(100.0 * count(*) filter (where ${done} - ${start} > interval '${SERVE_TARGET_MIN} minutes' and extract(hour from ${start} at time zone 'Asia/Kuala_Lumpur') between 12 and 13)
        / nullif(count(*) filter (where extract(hour from ${start} at time zone 'Asia/Kuala_Lumpur') between 12 and 13), 0))::int as lunch_over_pct`;

type Raw = { key: string; channel: string; orders: number; median_min: number; over_pct: number; lunch_over_pct: number | null };

export const FP1_JOB: JobDef<Ctx> = {
  agent: "floor-planner", id: "FP1",
  due: (now) => mytHour(now) === 9 && new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 1,
  run: async ({ db }, now) => {
    const from = lastWeekStart(now), to = new Date(from.getTime() + 7 * DAY);
    const outlets = await db.outlet.findMany({ where: { status: "ACTIVE" }, select: { name: true, loyaltyOutletId: true, pickupStoreId: true } });
    const pos = await db.$queryRawUnsafe<Raw[]>(
      `select o.outlet_id::text as key, case when coalesce(to_jsonb(o)->>'order_type', '') ilike '%take%' then 'takeaway' else 'dine-in' end as channel, ${STATS("coalesce(o.served_at, o.ready_at)")}
         from pos_orders o
        where o.created_at >= $1 and o.created_at < $2 and o.status = 'completed'
          and coalesce(o.served_at, o.ready_at) > o.created_at and coalesce(o.served_at, o.ready_at) < o.created_at + interval '2 hours'
        group by 1, 2`, from, to).catch(() => [] as Raw[]);
    const app = await db.$queryRawUnsafe<Raw[]>(
      `select o.store_id::text as key, case when coalesce(to_jsonb(o)->>'order_type', '') ilike '%dine%' or coalesce(to_jsonb(o)->>'table_number', '') <> '' then 'QR table' else 'app pickup' end as channel,
              ${STATS("coalesce(o.ready_at, o.completed_at)")}
         from orders o
        where o.created_at >= $1 and o.created_at < $2
          and coalesce(o.ready_at, o.completed_at) > o.created_at and coalesce(o.ready_at, o.completed_at) < o.created_at + interval '2 hours'
        group by 1, 2`, from, to).catch(() => [] as Raw[]);
    const failed = await db.$queryRawUnsafe<{ key: string; n: number; rm: number }[]>(
      `select store_id::text as key, count(*)::int as n, coalesce(sum((to_jsonb(o)->>'total')::numeric), 0)::float as rm
         from orders o where o.created_at >= $1 and o.created_at < $2 and o.status = 'failed' group by 1`, from, to).catch(() => []);
    const byLoyalty = new Map(outlets.filter((o) => o.loyaltyOutletId).map((o) => [o.loyaltyOutletId!, o.name]));
    const byStore = new Map(outlets.filter((o) => o.pickupStoreId).map((o) => [o.pickupStoreId!, o.name]));
    const rows: ServeRow[] = [
      ...pos.filter((r) => byLoyalty.has(r.key)).map((r) => ({ outlet: byLoyalty.get(r.key)!, channel: r.channel, orders: r.orders, medianMin: r.median_min, overPct: r.over_pct, lunchOverPct: r.lunch_over_pct })),
      ...app.filter((r) => byStore.has(r.key)).map((r) => ({ outlet: byStore.get(r.key)!, channel: r.channel, orders: r.orders, medianMin: r.median_min, overPct: r.over_pct, lunchOverPct: r.lunch_over_pct })),
    ];
    const wk = weekKey(from);
    const p = serviceProposal(wk, `week of ${Number(wk.slice(8, 10))} ${MONTHS[Number(wk.slice(5, 7)) - 1]}`, rows,
      failed.filter((f) => byStore.has(f.key)).map((f) => ({ outlet: byStore.get(f.key)!, n: f.n, rm: f.rm })));
    return { proposals: p ? [p] : [], items: rows.length, note: p ? p.summary : "Too few timed orders last week" };
  },
};

export const FLOOR_JOBS = [FP1_JOB];
