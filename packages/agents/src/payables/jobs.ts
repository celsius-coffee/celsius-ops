// Payables' jobs on the runtime (docs/agents/payables/birth-kit.md § 2),
// Malaysia time:
//   P1  daily 8 AM: bills paid twice (two bank transfers on one bill; one bill number inside two paid bills), last 120 days
//   P2  daily 8 AM: yesterday's bills paid with a warning still open
//   P3  Mondays 9 AM: bills still open, oldest first; paid-but-not-marked
//   P4  Mondays 9 AM: last week's ingredient and delivery payments with no bill
// It reads only: it never pays, marks a bill paid or writes to a supplier.
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "../core/run";
import { addDays, lastWeekStart, mytDay, mytHour, weekKey } from "../core/time";
import { loadOpenBills, loadPaidBills, loadUnbilledLines, loadWarnedBills } from "./load";
import { shortByOrder } from "../links";
import { noBillProposal, openProposal, paidTwice, twiceProposal, warnedProposal } from "./checks";

type Ctx = { db: PrismaClient };
const DAY = 86_400_000;
const monday = (now: Date) => new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 1;

/** A double payment shows up when the bank statement is matched, often days later, so P1 looks back this far. */
export const P1_LOOKBACK_DAYS = 120;

export const P1_JOB: JobDef<Ctx> = {
  agent: "payables", id: "P1",
  due: (now) => mytHour(now) === 8,
  run: async ({ db }, now) => {
    const bills = await loadPaidBills(db, addDays(mytDay(now), -P1_LOOKBACK_DAYS));
    const cases = paidTwice(bills);
    // one card per case, keyed by the bill: a case a person answered is never raised again (saveProposals)
    return { proposals: cases.map(twiceProposal), items: bills.length, exceptions: cases.length, note: `${bills.length} paid bills checked, ${cases.length} possibly paid twice` };
  },
};

export const P2_JOB: JobDef<Ctx> = {
  agent: "payables", id: "P2",
  due: (now) => mytHour(now) === 8,
  run: async ({ db }, now) => {
    const day = addDays(mytDay(now), -1);
    const bills = await loadWarnedBills(db, day);
    const p = warnedProposal(day, bills);
    return { proposals: p ? [p] : [], items: bills.length, note: p ? p.summary : `No bill paid on ${day} with a warning open` };
  },
};

export const P3_JOB: JobDef<Ctx> = {
  agent: "payables", id: "P3",
  due: (now) => mytHour(now) === 9 && monday(now),
  run: async ({ db }, now) => {
    const bills = await loadOpenBills(db, await shortByOrder(db, now));
    const p = openProposal(weekKey(now), mytDay(now), bills);
    return { proposals: p ? [p] : [], items: bills.length, note: p ? p.summary : "No open bills" };
  },
};

export const P4_JOB: JobDef<Ctx> = {
  agent: "payables", id: "P4",
  due: (now) => mytHour(now) === 9 && monday(now),
  run: async ({ db }, now) => {
    const start = lastWeekStart(now);
    const lines = await loadUnbilledLines(db, start, new Date(start.getTime() + 7 * DAY));
    const wk = weekKey(start);
    const label = `week of ${Number(wk.slice(8, 10))} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(wk.slice(5, 7)) - 1]}`;
    const p = noBillProposal(weekKey(start), label, lines);
    return { proposals: p ? [p] : [], items: lines.length, note: p ? p.summary : "Every ingredient payment last week has a bill" };
  },
};

export const PAYABLES_JOBS = [P1_JOB, P2_JOB, P3_JOB, P4_JOB];
