// Reads "StockMovement" for the Stock history page: what moved, why, who did it,
// and the balance before and after.

import { Prisma, type StockMoveReason } from "@celsius/db";
import { prisma } from "@/lib/prisma";

export const REASON_LABEL: Record<StockMoveReason, string> = {
  RECEIVED: "Received",
  SOLD: "Sold at the till",
  SALE_CANCELLED: "Sale cancelled",
  USED: "Used, worked out from sales",
  WASTED: "Wasted",
  COUNTED: "Counted",
  TRANSFER_OUT: "Sent to another outlet",
  TRANSFER_IN: "Arrived from another outlet",
  TRANSFER_RETURNED: "Transfer cancelled",
};

/** One line as read: a single movement, or one run of sales on the same day. */
export type MovementRow = {
  id: string;
  productId: string;
  product: string;
  unit: string;
  reason: StockMoveReason;
  delta: number;
  before: number;
  after: number;
  moves: number;
  by: string | null;
  note: string | null;
  at: Date;
};

export type HistoryLine = {
  id: string;
  productId: string;
  product: string;
  unit: string;
  reason: StockMoveReason;
  what: string;
  change: number;
  before: number;
  after: number;
  by: string | null;
  note: string | null;
  at: string;
  /** More was taken than the system had: the balance stopped at zero. */
  short: number | null;
  /** The balance changed since the line before with nothing recorded. */
  unrecorded: number | null;
};

const round = (n: number) => Math.round(n * 1000) / 1000;

/** `rows` newest first. */
export function toHistory(rows: MovementRow[]): HistoryLine[] {
  const newer = new Map<string, HistoryLine>();
  return rows.map((r) => {
    const change = round(r.after - r.before);
    const short = round(change - r.delta);
    const line: HistoryLine = {
      id: r.id,
      productId: r.productId,
      product: r.product,
      unit: r.unit,
      reason: r.reason,
      what: r.moves > 1 ? `${REASON_LABEL[r.reason]}, ${r.moves} times` : REASON_LABEL[r.reason],
      change,
      before: round(r.before),
      after: round(r.after),
      by: r.by,
      note: r.moves > 1 ? null : r.note,
      at: r.at.toISOString(),
      short: r.reason !== "COUNTED" && short > 0 ? short : null,
      unrecorded: null,
    };
    // The next newer line for this item should start where this one ended.
    const next = newer.get(r.productId);
    if (next) next.unrecorded = round(next.before - line.after) || null;
    newer.set(r.productId, line);
    return line;
  });
}

const LIMIT = 300;

/**
 * One item: everything, with a day's sales in a row as one line. All items:
 * everything except sales, which would bury the rest.
 */
export async function loadStockHistory(opts: { outletId: string; productId: string | null; days: number }) {
  const since = new Date(Date.now() - opts.days * 86_400_000);
  const scope = opts.productId
    ? Prisma.sql`AND s."productId" = ${opts.productId}`
    : Prisma.sql`AND s."reason" NOT IN ('SOLD', 'SALE_CANCELLED')`;
  const rows = await prisma.$queryRaw<
    Array<Omit<MovementRow, "delta" | "before" | "after"> & { delta: Prisma.Decimal; before: Prisma.Decimal; after: Prisma.Decimal }>
  >`
    WITH moves AS (
      SELECT s.*, (s."createdAt" + interval '8 hours')::date AS day
      FROM "StockMovement" s
      WHERE s."outletId" = ${opts.outletId} AND s."createdAt" >= ${since} ${scope}
    ), runs AS (
      SELECT m.*, CASE WHEN m."reason" = 'SOLD'
        THEN row_number() OVER (PARTITION BY m."productId" ORDER BY m."id")
           - row_number() OVER (PARTITION BY m."productId", m."reason", m.day ORDER BY m."id")
        ELSE m."id" END AS run
      FROM moves m
    )
    SELECT max(r."id")::text AS id, r."productId", p."name" AS product, p."baseUom" AS unit, r."reason",
           sum(r."delta") AS delta,
           (array_agg(r."balanceBefore" ORDER BY r."id"))[1] AS before,
           (array_agg(r."balanceAfter" ORDER BY r."id" DESC))[1] AS after,
           count(*)::int AS moves, max(u."name") AS by, max(r."note") AS note, max(r."createdAt") AS at
    FROM runs r
    JOIN "Product" p ON p."id" = r."productId"
    LEFT JOIN "User" u ON u."id" = r."actorId"
    GROUP BY r."productId", p."name", p."baseUom", r."reason", r.day, r.run
    ORDER BY max(r."id") DESC
    LIMIT ${LIMIT}`;

  const lines = toHistory(
    rows.map((r) => ({ ...r, delta: Number(r.delta), before: Number(r.before), after: Number(r.after) })),
  );
  // Without the sales in view, "nothing recorded" would be wrong for every item.
  if (!opts.productId) for (const line of lines) line.unrecorded = null;
  return { lines, more: rows.length === LIMIT };
}
