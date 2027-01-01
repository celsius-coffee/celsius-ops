// The Reputation agent's jobs on the runtime (docs/agents/reputation/birth-kit.md § 2),
// Malaysia time:
//   RP1  daily 10 AM: 1-3 star reviews whose drafted reply is not posted
//   RP2  Mondays 9 AM: last week on Google by outlet (rating, new reviews, count drops, what good reviews ask for)
// The Google Maps rank (was RP3) is the Marketing agent's M3 since 23 Dec 2026.
// It never posts a reply: Office's own auto-reply for 4-5 stars stays as it is.
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "../core/run";
import { lastWeekStart, mytDay, mytHour, weekKey } from "../core/time";
import { slowService } from "../links";
import { badReviewsProposal, weekProposal } from "./checks";
import { loadBadReviews, loadReviewWeek } from "./load";

type Ctx = { db: PrismaClient };
const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const RP1_JOB: JobDef<Ctx> = {
  agent: "reputation", id: "RP1",
  due: (now) => mytHour(now) === 10,
  run: async ({ db }, now) => {
    const reviews = await loadBadReviews(db, now);
    const p = badReviewsProposal(mytDay(now), reviews, reviews.length ? await slowService(db, now) : undefined);
    return { proposals: p ? [p] : [], items: reviews.length, note: p ? p.summary : "No bad review waiting for a reply" };
  },
};

export const RP2_JOB: JobDef<Ctx> = {
  agent: "reputation", id: "RP2",
  due: (now) => mytHour(now) === 9 && new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 1,
  run: async ({ db }, now) => {
    const start = lastWeekStart(now);
    const wk = weekKey(start);
    // the Sunday before the week as the baseline, through the week's Sunday (snapshotDate is a plain date)
    const from = new Date(Date.parse(`${wk}T00:00:00Z`) - DAY), to = new Date(Date.parse(`${wk}T00:00:00Z`) + 6 * DAY);
    const outlets = await loadReviewWeek(db, from, to);
    const p = weekProposal(wk, `week of ${Number(wk.slice(8, 10))} ${MONTHS[Number(wk.slice(5, 7)) - 1]}`, outlets);
    return { proposals: p ? [p] : [], items: outlets.length, note: p ? p.summary : "No review snapshots last week" };
  },
};

export const REPUTATION_JOBS = [RP1_JOB, RP2_JOB];
