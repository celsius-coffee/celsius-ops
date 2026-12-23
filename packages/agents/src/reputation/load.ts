// The Reputation agent's reads (docs/agents/reputation/birth-kit.md § 3). Read only.
import type { PrismaClient } from "@prisma/client";
import { mytDay } from "../core/time";
import type { BadReview, OutletWeek } from "./checks";

type Db = Pick<PrismaClient, "reviewReplyDraft" | "reviewDailySnapshot" | "reviewImprovementFlag">;

/** 1-3 star reviews from the last 60 days whose drafted reply is still pending. */
export async function loadBadReviews(db: Db, now: Date): Promise<BadReview[]> {
  const rows = await db.reviewReplyDraft.findMany({
    where: { status: "pending", rating: { lte: 3 }, createdAt: { gte: new Date(now.getTime() - 60 * 86_400_000) } },
    select: { id: true, rating: true, reviewerName: true, comment: true, createdAt: true, outlet: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.id, outlet: r.outlet.name, reviewer: r.reviewerName, rating: r.rating, comment: r.comment, drafted: mytDay(r.createdAt) }));
}

/** Daily snapshots in [from, to] (dates) and the improvement points raised in good reviews since `from`, by outlet. */
export async function loadReviewWeek(db: Db, from: Date, to: Date): Promise<OutletWeek[]> {
  const [snaps, flags] = await Promise.all([
    db.reviewDailySnapshot.findMany({
      where: { snapshotDate: { gte: from, lte: to } },
      select: { snapshotDate: true, reviewCount: true, averageRating: true, recentResponded: true, recentFetched: true, outlet: { select: { name: true } } },
    }),
    db.reviewImprovementFlag.findMany({ where: { createdAt: { gte: from } }, select: { point: true, outlet: { select: { name: true } } } }),
  ]);
  const by = new Map<string, OutletWeek>();
  const at = (o: string) => by.get(o) ?? by.set(o, { outlet: o, snaps: [], complaints: [] }).get(o)!;
  for (const s of snaps) at(s.outlet.name).snaps.push({ day: s.snapshotDate.toISOString().slice(0, 10), count: s.reviewCount, rating: s.averageRating, responded: s.recentResponded, fetched: s.recentFetched });
  for (const f of flags) at(f.outlet.name).complaints.push(f.point);
  return [...by.values()];
}
