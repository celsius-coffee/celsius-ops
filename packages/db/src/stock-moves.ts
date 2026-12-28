// Every change to stock goes through here (or through the till's database
// trigger, pos_apply_item_stock), so that a balance never moves without a row in
// "StockMovement" saying why, from what, and by whom.
//
// Quantities are always in the item's base unit and land on its one balance row
// (productPackageId null). Convert packages first.

import { Prisma, type PrismaClient, type StockMoveReason } from "@prisma/client";

/** The global client, or the client of a transaction already running. */
export type StockDb = PrismaClient | Prisma.TransactionClient;

export interface StockSource {
  reason: StockMoveReason;
  /** The record behind the change, e.g. "Receiving" and its id. */
  refType: string;
  refId: string;
  /** The person who did it; null when a job did. */
  actorId: string | null;
  note?: string | null;
}

export interface StockLine {
  productId: string;
  quantity: number;
}

/** Total per item, in a fixed order. */
export function totalPerItem(lines: StockLine[]): StockLine[] {
  const totals = new Map<string, number>();
  for (const line of lines) {
    const quantity = Number(line.quantity);
    if (!Number.isFinite(quantity)) throw new Error(`Stock quantity for ${line.productId} is not a number`);
    totals.set(line.productId, (totals.get(line.productId) ?? 0) + quantity);
  }
  return [...totals]
    .map(([productId, quantity]) => ({ productId, quantity }))
    .sort((a, b) => (a.productId < b.productId ? -1 : 1));
}

/** Add to stock, or take from it with a negative quantity. Stops at zero. */
export async function moveStock(db: StockDb, outletId: string, lines: StockLine[], source: StockSource) {
  const moves = totalPerItem(lines).filter((l) => l.quantity !== 0);
  await write(db, outletId, moves, source, (before, quantity) => before.plus(quantity));
}

/** Set stock to what was counted. Recorded even when the count agreed. */
export async function countStock(db: StockDb, outletId: string, lines: StockLine[], source: StockSource) {
  await write(db, outletId, totalPerItem(lines), source, (_before, quantity) => new Prisma.Decimal(quantity));
}

const ZERO = new Prisma.Decimal(0);

async function write(
  db: StockDb,
  outletId: string,
  lines: StockLine[],
  source: StockSource,
  target: (before: Prisma.Decimal, quantity: number) => Prisma.Decimal,
) {
  if (lines.length === 0) return;

  const run = async (tx: Prisma.TransactionClient) => {
    const productIds = lines.map((l) => l.productId);
    // One stock writer per outlet at a time; the till's function takes this lock too.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('stock:' || ${outletId}::text, 0))`;
    await tx.$executeRaw`
      INSERT INTO "StockBalance" ("id", "outletId", "productId", "quantity", "lastUpdated")
      SELECT gen_random_uuid()::text, ${outletId}, p, 0, now() FROM unnest(${productIds}::text[]) AS p
      ON CONFLICT ("outletId", "productId") WHERE "productPackageId" IS NULL DO NOTHING`;
    const rows = await tx.$queryRaw<{ id: string; productId: string; quantity: Prisma.Decimal }[]>`
      SELECT "id", "productId", "quantity" FROM "StockBalance"
      WHERE "outletId" = ${outletId} AND "productId" = ANY(${productIds}) AND "productPackageId" IS NULL
      FOR UPDATE`;
    const balances = new Map(rows.map((r) => [r.productId, r]));

    const moves = lines.map((line) => {
      const row = balances.get(line.productId)!;
      const before = new Prisma.Decimal(row.quantity);
      const wanted = target(before, line.quantity);
      return { rowId: row.id, productId: line.productId, before, delta: wanted.minus(before), after: Prisma.Decimal.max(ZERO, wanted) };
    });

    await tx.$executeRaw`
      UPDATE "StockBalance" b SET "quantity" = v.after::numeric, "lastUpdated" = now()
      FROM unnest(${moves.map((m) => m.rowId)}::text[], ${moves.map((m) => m.after.toFixed())}::text[]) AS v(id, after)
      WHERE b."id" = v.id`;
    await tx.stockMovement.createMany({
      data: moves.map((m) => ({
        outletId,
        productId: m.productId,
        reason: source.reason,
        delta: m.delta,
        balanceBefore: m.before,
        balanceAfter: m.after,
        refType: source.refType,
        refId: source.refId,
        actorId: source.actorId,
        note: source.note || null,
      })),
    });
  };

  if ("$transaction" in db && typeof db.$transaction === "function") {
    await db.$transaction(run, { timeout: 20_000 });
  } else {
    await run(db);
  }
}
