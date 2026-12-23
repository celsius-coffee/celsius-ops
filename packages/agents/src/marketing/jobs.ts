// The Marketing agent's jobs on the runtime (docs/agents/marketing/birth-kit.md § 2),
// Malaysia time. Role key "growth".
//   M1  daily 11 AM: today's loop texts; a card only when the provider refused 20% or more, or texts are stuck
//   M2  Mondays 9 AM: the last 4 weeks' measured rounds by loop, texted against the holdout, with the cost
//   M3  the 1st, 9 AM: last month's Google Maps rank against the month before (was Reputation's RP3)
//   M4  daily 9 AM: yesterday's Google Ads; a card when a live campaign showed nowhere, spend jumped, the sync is late or a budget changed
//   M5  Mondays 9 AM: last week's Google Ads by campaign, and Google bills not marked paid
// It reads only: it never sends a text, pauses a loop, changes a budget or posts anything.
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "../core/run";
import { addDays, lastWeekStart, mytDay, mytHour, mytStart, weekKey } from "../core/time";
import { adsDayProposal, adsWeekProposal, rankProposal, smsDayProposal, smsWeekProposal } from "./checks";
import { loadAdsBills, loadAdsDay, loadAdsWeek, loadBudgetChanges, loadLoopDay, loadLoopResults, loadRankScans, loadSmsSettings, loadSyncAge } from "./load";

type Ctx = { db: PrismaClient };
const DAY = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monday = (now: Date) => new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 1;
const weekWords = (wk: string) => `week of ${Number(wk.slice(8, 10))} ${MONTHS[Number(wk.slice(5, 7)) - 1]}`;

export const M1_JOB: JobDef<Ctx> = {
  agent: "growth", id: "M1",
  due: (now) => mytHour(now) === 11,
  run: async ({ db }, now) => {
    const today = mytDay(now);
    const [{ provider, paused }, loops] = await Promise.all([loadSmsSettings(db), loadLoopDay(db, mytStart(today), mytStart(addDays(today, 1)), now)]);
    const p = smsDayProposal(today, provider, loops, paused);
    const sent = loops.reduce((s, l) => s + l.sent, 0), failed = loops.reduce((s, l) => s + l.failed, 0);
    return { proposals: p ? [p] : [], items: sent + failed, note: p ? p.summary : `${sent} texts sent, ${failed} failed, through ${provider ?? "the default provider"}` };
  },
};

export const M2_JOB: JobDef<Ctx> = {
  agent: "growth", id: "M2",
  due: (now) => mytHour(now) === 9 && monday(now),
  run: async ({ db }, now) => {
    const wk = weekKey(lastWeekStart(now));
    const loops = await loadLoopResults(db, new Date(now.getTime() - 28 * DAY));
    const p = smsWeekProposal(wk, weekWords(wk), loops);
    return { proposals: p ? [p] : [], items: loops.length, note: p ? p.summary : "No rounds measured in 4 weeks" };
  },
};

export const M3_JOB: JobDef<Ctx> = {
  agent: "growth", id: "M3",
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

export const M4_JOB: JobDef<Ctx> = {
  agent: "growth", id: "M4",
  due: (now) => mytHour(now) === 9,
  run: async ({ db }, now) => {
    const yesterday = addDays(mytDay(now), -1);
    const [campaigns, changes, syncAge] = await Promise.all([
      loadAdsDay(db, yesterday), loadBudgetChanges(db, mytStart(yesterday), mytStart(mytDay(now))), loadSyncAge(db, now),
    ]);
    const p = adsDayProposal(yesterday, campaigns, changes, syncAge);
    const spent = campaigns.reduce((s, c) => s + c.costRm, 0);
    return { proposals: p ? [p] : [], items: campaigns.length, note: p ? p.summary : `RM ${Math.round(spent)} spent, nothing off normal` };
  },
};

export const M5_JOB: JobDef<Ctx> = {
  agent: "growth", id: "M5",
  due: (now) => mytHour(now) === 9 && monday(now),
  run: async ({ db }, now) => {
    const wk = weekKey(lastWeekStart(now));
    const [campaigns, bills] = await Promise.all([loadAdsWeek(db, wk), loadAdsBills(db, mytDay(now).slice(0, 7))]);
    const p = adsWeekProposal(wk, weekWords(wk), campaigns, bills);
    return { proposals: p ? [p] : [], items: campaigns.length, note: p ? p.summary : "No ad spend last week" };
  },
};

export const MARKETING_JOBS = [M1_JOB, M2_JOB, M3_JOB, M4_JOB, M5_JOB];
