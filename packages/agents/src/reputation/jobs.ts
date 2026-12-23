// The Reputation agent's jobs on the runtime (docs/agents/reputation/birth-kit.md § 2),
// Malaysia time:
//   RP1  daily 10 AM: 1-3 star reviews whose drafted reply is not posted
//   RP2  Mondays 9 AM: last week on Google by outlet (rating, new reviews, count drops, what good reviews ask for)
//   RP3  the 1st, 9 AM: last month's Google Maps rank against the month before
// It never posts a reply: Office's own auto-reply for 4-5 stars stays as it is.
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "../core/run";
import { lastWeekStart, mytDay, mytHour, weekKey } from "../core/time";
import { badReviewsProposal, rankProposal, weekProposal } from "./checks";
import { loadBadReviews, loadRankScans, loadReviewWeek } from "./load";

type Ctx = { db: PrismaClient };
const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export const RP1_JOB: JobDef<Ctx> = {
  agent: "reputation", id: "RP1",
  due: (now) => mytHour(now) === 10,
  run: async ({ db }, now) => {
    const reviews = await loadBadReviews(db, now);
    const p = badReviewsProposal(mytDay(now), reviews);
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

export const RP3_JOB: JobDef<Ctx> = {
  agent: "reputation", id: "RP3",
  due: (now) => mytHour(now) === 9 && mytDay(now).endsWith("-01"),
  run: async ({ db }, now) => {
    const today = mytDay(now);
    const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
    const mStart = (yy: number, mm: number) => new Date(`${yy + Math.floor((mm - 1) / 12)}-${String(((mm - 1 + 12) % 12) + 1).padStart(2, "0")}-01T00:00:00+08:00`);
    const last = mStart(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1), before = mStart(m <= 2 ? y - 1 : y, m <= 2 ? m + 10 : m - 2), thisMonth = mStart(y, m);
    const [nowScans, beforeScans] = await Promise.all([loadRankScans(db, last, thisMonth), loadRankScans(db, before, last)]);
    const month = mytDay(last).slice(0, 7);
    const p = rankProposal(month, MONTH_NAMES[Number(month.slice(5, 7)) - 1], nowScans, beforeScans);
    return { proposals: p ? [p] : [], items: nowScans.length, note: p ? p.summary : "No rank scans last month" };
  },
};

export const REPUTATION_JOBS = [RP1_JOB, RP2_JOB, RP3_JOB];
