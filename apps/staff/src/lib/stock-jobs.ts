// The stock jobs waiting at an outlet: Sunday's count and transfers on the way
// in. Today and the Stock tab both show them.
import { isSundayCountDone, sundayCountDue } from "@celsius/db";
import { prisma } from "./prisma";

/** Older transfers are for the Office to sort out, not a job for today's crew. */
const TRANSFER_DAYS = 14;

export type StockJobs = {
  /** Sunday's count can be done now (Sunday 5 AM to noon on Monday). */
  countDue: boolean;
  countDone: boolean;
  /** Someone has started it. */
  countOpen: boolean;
  lastCheckTime: string | null;
  /** Names of the outlets that sent stock here and are waiting for it to be received. */
  transfersIn: string[];
};

export async function loadStockJobs(outletId: string, now = new Date()): Promise<StockJobs> {
  const sunday = sundayCountDue(now);
  const [counts, last, transfers] = await Promise.all([
    sunday
      ? prisma.stockCount.findMany({
          where: { outletId, frequency: "WEEKLY", countDate: { gte: new Date(`${sunday}T00:00:00+08:00`) } },
          select: { status: true, countDate: true, submittedAt: true, notes: true },
        })
      : [],
    prisma.stockCount.findFirst({
      where: { outletId, status: { in: ["SUBMITTED", "REVIEWED"] } },
      orderBy: { countDate: "desc" },
      select: { submittedAt: true, countDate: true },
    }),
    prisma.stockTransfer.findMany({
      where: { toOutletId: outletId, status: "PENDING", createdAt: { gte: new Date(now.getTime() - TRANSFER_DAYS * 86_400_000) } },
      select: { fromOutlet: { select: { name: true } } },
    }),
  ]);
  const finished = counts.filter((c) => c.status !== "DRAFT");
  return {
    countDue: sunday !== null,
    countDone: sunday !== null && isSundayCountDone(sunday, finished),
    countOpen: counts.some((c) => c.status === "DRAFT"),
    lastCheckTime: (last?.submittedAt ?? last?.countDate)?.toISOString() ?? null,
    transfersIn: transfers.map((t) => t.fromOutlet.name),
  };
}
