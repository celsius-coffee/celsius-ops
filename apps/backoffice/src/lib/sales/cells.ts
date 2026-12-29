// Sales for Today and Sales, already added up by the database: one row per
// outlet, day, hour and channel, never one row per order. Counts the same
// orders as app/api/sales/_lib/unified-sales.ts (the reference;
// cells.test.ts pins the rules): Hubbo before its handover, StoreHub
// until the outlet's cutover (only outside delivery after it), then the POS and
// the pickup app. Nilai and IOI Mall report weekly by payment advice, so they
// are not here.
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PICKUP_PAID_STATUSES, HUBBO_HANDOVER_AT } from "@/app/api/sales/_lib/unified-sales";
import type { Channel, SalesCell } from "@/lib/sales/math";

export type SalesOutlet = {
  id: string;
  name: string;
  loyaltyOutletId: string | null;
  pickupStoreId: string | null;
  posNativeCutoverAt: Date | null;
};

/** Outlets that sell through our own POS, in the order the team uses. */
export async function salesOutlets(only?: string | null): Promise<SalesOutlet[]> {
  const rows = await prisma.outlet.findMany({
    where: { status: "ACTIVE", loyaltyOutletId: { not: null }, posNativeCutoverAt: { not: null }, ...(only ? { id: only } : {}) },
    select: { id: true, name: true, loyaltyOutletId: true, pickupStoreId: true, posNativeCutoverAt: true },
    orderBy: { posNativeCutoverAt: "asc" },
  });
  return rows;
}

const start = (day: string) => new Date(`${day}T00:00:00+08:00`);
const end = (day: string) => new Date(start(day).getTime() + 86_400_000);
const FAR = new Date("1900-01-01T00:00:00Z");

/**
 * Sales from `from` to `to` (Malaysia dates, both included).
 * `clock` ("14:35:00") marks each row as before or after that time of day, so a
 * part day can be compared with the same part of an earlier one.
 * `daily` drops the hour and channel split, for long trends.
 */
export async function salesCells(outlets: SalesOutlet[], from: string, to: string, { clock = "24:00:00", daily = false }: { clock?: string; daily?: boolean } = {}): Promise<SalesCell[]> {
  if (!outlets.length) return [];
  const a = start(from), z = end(to);
  const o = Prisma.join(outlets.map((x) => Prisma.sql`(${x.id}::text, ${x.loyaltyOutletId ?? ""}::text, ${x.pickupStoreId ?? ""}::text, ${x.posNativeCutoverAt ?? FAR}::timestamptz, ${HUBBO_HANDOVER_AT[x.id] ?? FAR}::timestamptz)`));
  const cut = outlets.reduce((m, x) => Math.max(m, x.posNativeCutoverAt?.getTime() ?? 0), 0);
  // The two old tills are read only when the dates reach back to them.
  const old = a.getTime() < cut;
  const archive = old
    ? Prisma.sql`
      UNION ALL
      SELECT o.id, h.transaction_time, 'pos', h.nett, COALESCE(h.item_count, 0), false, NULL::numeric
        FROM hubbo_sales h JOIN o ON o.id = h.outlet_id
       WHERE NOT h.is_refund AND h.transaction_time >= ${a} AND h.transaction_time < ${z} AND h.transaction_time < o.hubbo
      UNION ALL
      SELECT o.id, s.transaction_time,
             CASE WHEN s.channel ILIKE '%grab%' THEN 'grab' WHEN s.channel ~* 'beep|panda|shopee|deliver' THEN 'other' ELSE 'pos' END,
             s.total, COALESCE(s.item_count, 0), false, NULL::numeric
        FROM storehub_sales s JOIN o ON o.id = s.outlet_id
       WHERE NOT s.is_cancelled AND (s.status IS NULL OR s.status <> 'paymentCancelled')
         AND s.transaction_time >= ${a} AND s.transaction_time < ${z} AND s.transaction_time >= o.hubbo
         AND (s.transaction_time < o.cut OR s.channel ~* 'grab|panda|shopee|beep|deliver')`
    : Prisma.empty;
  const hour = daily ? Prisma.sql`0` : Prisma.sql`extract(hour FROM b.ts AT TIME ZONE 'Asia/Kuala_Lumpur')::int`;
  const ch = daily ? Prisma.sql`'pos'` : Prisma.sql`b.ch`;
  const early = daily ? Prisma.sql`true` : Prisma.sql`(b.ts AT TIME ZONE 'Asia/Kuala_Lumpur')::time <= ${clock}::time`;
  const items = daily
    ? { pos: Prisma.sql`0`, app: Prisma.sql`0` }
    : {
        pos: Prisma.sql`(SELECT COALESCE(sum(i.quantity), 0) FROM pos_order_items i WHERE i.order_id = p.id)`,
        app: Prisma.sql`(SELECT COALESCE(sum(i.quantity), 0) FROM order_items i WHERE i.order_id = r.id)`,
      };
  const rows = await prisma.$queryRaw<{ o: string; d: string; h: number; c: Channel; e: boolean; n: number; s: number; i: number; m: number; ms: number; t: number; f: number }[]>`
    WITH o(id, slug, store, cut, hubbo) AS (VALUES ${o}),
    b(outlet, ts, ch, total, items, member, mins) AS (
      SELECT o.id, p.created_at,
             CASE WHEN p.source ILIKE '%grab%' THEN 'grab'
                  WHEN p.source ~* 'panda|shopee|deliveroo' OR p.order_type = 'delivery' THEN 'other'
                  WHEN p.source IN ('qr', 'qr_table', 'table') THEN 'qr' ELSE 'pos' END,
             p.total / 100.0, ${items.pos}, COALESCE(p.loyalty_phone, '') <> '',
             extract(epoch FROM COALESCE(p.served_at, p.ready_at) - p.created_at) / 60
        FROM pos_orders p JOIN o ON o.slug = p.outlet_id
       WHERE p.status = 'completed' AND p.refund_of_order_id IS NULL
         AND p.created_at >= ${a} AND p.created_at < ${z} AND p.created_at >= o.cut
      UNION ALL
      SELECT o.id, r.created_at, CASE WHEN r.source ILIKE '%qr%' THEN 'qr' ELSE 'app' END,
             r.total / 100.0, ${items.app}, COALESCE(r.loyalty_phone, r.loyalty_id, '') <> '',
             extract(epoch FROM r.ready_at - r.created_at) / 60
        FROM orders r JOIN o ON o.store = r.store_id
       WHERE r.status IN (${Prisma.join(PICKUP_PAID_STATUSES)}) AND r.created_at >= ${a} AND r.created_at < ${z}
      ${archive}
    )
    SELECT b.outlet AS o, to_char(b.ts AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM-DD') AS d, ${hour} AS h, ${ch} AS c, ${early} AS e,
           count(*)::int AS n, COALESCE(sum(b.total), 0)::float8 AS s, COALESCE(sum(b.items), 0)::int AS i,
           count(*) FILTER (WHERE b.member)::int AS m, COALESCE(sum(b.total) FILTER (WHERE b.member), 0)::float8 AS ms,
           -- an order left open for over an hour was forgotten, not served late
           count(*) FILTER (WHERE b.mins > 0 AND b.mins < 60)::int AS t, count(*) FILTER (WHERE b.mins > 0 AND b.mins <= 15)::int AS f
      FROM b GROUP BY 1, 2, 3, 4, 5`;
  return rows.map((r) => ({ outletId: r.o, day: r.d, hour: Number(r.h), channel: r.c, early: r.e, orders: r.n, sales: r.s, items: r.i, memberOrders: r.m, memberSales: r.ms, timed: r.t, fast: r.f }));
}
