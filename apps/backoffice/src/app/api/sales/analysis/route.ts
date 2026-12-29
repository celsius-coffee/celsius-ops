import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { addDaysMYT, startOfMonthMYT } from "@celsius/shared";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PICKUP_PAID_STATUSES } from "@/app/api/sales/_lib/unified-sales";
import { salesCells, type SalesOutlet } from "@/lib/sales/cells";
import { SALES_PERIODS, daysIn, group, likeForLike, salesPeriod, shortOutlet, type DayTotal, type Group, type PeriodPair, type SalesPeriod } from "@/lib/sales/math";
import { clockNow, outletScope } from "@/lib/sales/scope";

export const dynamic = "force-dynamic";

// GET /api/sales/analysis?period=&from=&to=&outletId=
// The Sales page's numbers for a period and the one before it, added up by the
// database. Items and payments come from /api/sales/reports when their tab opens.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 184;

export type GivenAway = { rewards: number; members: number; staff: number; offers: number };
export type SalesAnalysis = {
  at: string; today: string;
  period: PeriodPair & { key: SalesPeriod };
  scope: { all: boolean; outletId: string | null; outlets: { id: string; name: string }[] };
  picked: { id: string; name: string }[];
  now: Group; before: Group;
  /** each outlet's day totals, from the first of the month five months back */
  trend: DayTotal[];
  given: GivenAway | null;
  back: { now: number | null; before: number | null } | null;
};

export async function GET(request: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = request.nextUrl.searchParams;
  const key = SALES_PERIODS.find((p) => p.key === q.get("period"))?.key ?? "last7";
  const from = q.get("from") ?? "", to = q.get("to") ?? "";
  if (key === "custom" && (!DAY.test(from) || !DAY.test(to))) return NextResponse.json({ error: "Pick a start and an end date" }, { status: 400 });
  const at = new Date();
  const { today, clock } = clockNow(at);
  const period = salesPeriod(key, today, key === "custom" ? { from, to } : undefined);
  if (daysIn(period.cur) > MAX_DAYS) return NextResponse.json({ error: "Pick six months or less. Compare has longer periods." }, { status: 400 });
  try {
    const { allowed, picked } = await outletScope(user, q.get("outletId"));
    if (!picked.length) return NextResponse.json({ error: "No outlet to show" }, { status: 404 });
    let first = startOfMonthMYT(today);
    for (let i = 0; i < 5; i++) first = startOfMonthMYT(addDaysMYT(first, -1));
    const [now, before, trend, given, back] = await Promise.all([
      salesCells(picked, period.cur.from, period.cur.to, { clock }),
      salesCells(picked, period.prev.from, period.prev.to, { clock }),
      salesCells(picked, first, today, { daily: true }),
      loadGiven(picked, period.cur).catch((e) => { console.error("[sales/analysis] given", e); return null; }),
      loadCameBack(picked, today).catch((e) => { console.error("[sales/analysis] back", e); return null; }),
    ]);
    const ids = picked.map((o) => o.id);
    const body: SalesAnalysis = {
      at: at.toISOString(), today, period: { ...period, key },
      scope: { all: picked.length > 1, outletId: picked.length === 1 ? picked[0].id : null, outlets: allowed.map((o) => ({ id: o.id, name: shortOutlet(o.name) })) },
      picked: picked.map((o) => ({ id: o.id, name: shortOutlet(o.name) })),
      now: group(now, period.cur, ids), before: group(likeForLike(before, period), period.prev, ids),
      trend: trend.map((c) => ({ day: c.day, outletId: c.outletId, sales: c.sales, orders: c.orders })).sort((a, b) => a.day.localeCompare(b.day)),
      given, back,
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("[sales/analysis]", e);
    return NextResponse.json({ error: "Could not read the sales" }, { status: 500 });
  }
}

/** What was given away, by reason. Each order's discount is counted once. */
async function loadGiven(outlets: SalesOutlet[], r: { from: string; to: string }): Promise<GivenAway> {
  const a = new Date(`${r.from}T00:00:00+08:00`), z = new Date(new Date(`${r.to}T00:00:00+08:00`).getTime() + 86_400_000);
  const slugs = outlets.map((o) => o.loyaltyOutletId ?? ""), stores = outlets.map((o) => o.pickupStoreId ?? "");
  const [row] = await prisma.$queryRaw<{ rewards: number; members: number; staff: number; offers: number }[]>`
    WITH d(reward, promo, name) AS (
      SELECT COALESCE(reward_discount_amount, 0), GREATEST(COALESCE(discount_amount, 0) - COALESCE(reward_discount_amount, 0), 0), promo_name
        FROM pos_orders WHERE outlet_id IN (${Prisma.join(slugs)}) AND status = 'completed' AND refund_of_order_id IS NULL AND created_at >= ${a} AND created_at < ${z} AND discount_amount > 0
      UNION ALL
      SELECT COALESCE(reward_discount_amount, 0), COALESCE(promo_discount, 0) + COALESCE(first_order_discount_amount, 0), promo_name
        FROM orders WHERE store_id IN (${Prisma.join(stores)}) AND status IN (${Prisma.join(PICKUP_PAID_STATUSES)}) AND created_at >= ${a} AND created_at < ${z}
    )
    SELECT COALESCE(sum(reward), 0)::float8 / 100 AS rewards,
           COALESCE(sum(promo) FILTER (WHERE name ~* 'staff|black card'), 0)::float8 / 100 AS staff,
           COALESCE(sum(promo) FILTER (WHERE name ~* '(silver|gold|platinum) \\d+%' AND name !~* 'staff|black card'), 0)::float8 / 100 AS members,
           COALESCE(sum(promo) FILTER (WHERE name IS NULL OR name !~* 'staff|black card|(silver|gold|platinum) \\d+%'), 0)::float8 / 100 AS offers
      FROM d`;
  return row;
}

/** Of the members who ordered in the 30 days before, the share who ordered again in the 30 days after. */
async function loadCameBack(outlets: SalesOutlet[], today: string): Promise<{ now: number | null; before: number | null }> {
  const day = (n: number) => new Date(`${addDaysMYT(today, -n)}T00:00:00+08:00`);
  const slugs = outlets.map((o) => o.loyaltyOutletId ?? ""), stores = outlets.map((o) => o.pickupStoreId ?? "");
  const [r] = await prisma.$queryRaw<{ a: number; ab: number; b: number; bc: number }[]>`
    WITH v AS (
      SELECT right(regexp_replace(loyalty_phone, '\\D', '', 'g'), 9) AS who, created_at FROM pos_orders
       WHERE outlet_id IN (${Prisma.join(slugs)}) AND status = 'completed' AND COALESCE(loyalty_phone, '') <> '' AND created_at >= ${day(90)} AND created_at < ${day(0)}
      UNION ALL
      SELECT right(regexp_replace(loyalty_phone, '\\D', '', 'g'), 9), created_at FROM orders
       WHERE store_id IN (${Prisma.join(stores)}) AND status IN (${Prisma.join(PICKUP_PAID_STATUSES)}) AND COALESCE(loyalty_phone, '') <> '' AND created_at >= ${day(90)} AND created_at < ${day(0)}
    ), p AS (
      SELECT who, bool_or(created_at < ${day(60)}) AS x, bool_or(created_at >= ${day(60)} AND created_at < ${day(30)}) AS y, bool_or(created_at >= ${day(30)}) AS z FROM v GROUP BY who
    )
    SELECT count(*) FILTER (WHERE y)::int AS a, count(*) FILTER (WHERE y AND z)::int AS ab, count(*) FILTER (WHERE x)::int AS b, count(*) FILTER (WHERE x AND y)::int AS bc FROM p`;
  return { now: r?.a ? (r.ab / r.a) * 100 : null, before: r?.b ? (r.bc / r.b) * 100 : null };
}
