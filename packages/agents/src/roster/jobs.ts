// The Roster agent's jobs on the runtime (docs/agents/roster/birth-kit.md § 2),
// Malaysia time:
//   R1  Thursdays and Saturdays 10 AM: next week's roster not published
//   R2  daily 9 AM: yesterday's no-shows, late clock-ins, clock-ins with no shift, clock-outs the system closed
//   R3  Mondays 10 AM: clock-ins and overtime nobody decided, before pay
//   R4  Mondays 9 AM: last week's hours per RM 1,000 of sales against each outlet's usual
// It reads only: it never publishes a roster, approves hours or changes pay.
import type { PrismaClient } from "@prisma/client";
import type { ForecastSales } from "../forecaster/load";
import type { JobDef } from "../core/run";
import { addDays, lastWeekStart, mytDay, mytHour, weekKey } from "../core/time";
import { slowService, trustedForecast } from "../links";
import { attendanceDay, attendanceProposal, labourProposal, nextWeekProposal, per1k, undecidedProposal, type LabourWeek } from "./checks";
import { loadAttendanceDay, loadHours, loadRosterOutlets, loadUndecided, loadWeekRosters, salesBetween } from "./load";

type Ctx = { db: PrismaClient; sales?: ForecastSales };
const DAY = 86_400_000;
const weekday = (now: Date) => new Date(now.getTime() + 8 * 3_600_000).getUTCDay();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;

/** The Monday after `today` (YYYY-MM-DD). */
export const nextMonday = (today: string) => {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  return addDays(today, ((8 - dow) % 7) || 7);
};

export const R1_JOB: JobDef<Ctx> = {
  agent: "roster", id: "R1",
  due: (now) => mytHour(now) === 10 && [4, 6].includes(weekday(now)),
  run: async ({ db }, now) => {
    const today = mytDay(now), week = nextMonday(today);
    const [rosters, slow, expected] = await Promise.all([loadWeekRosters(db, week), slowService(db, now), trustedForecast(db, 7, now)]);
    const p = nextWeekProposal(week, today, rosters, { slow, expected });
    return { proposals: p ? [p] : [], items: rosters.length, note: p ? p.summary : `Every outlet's roster for the week of ${week} is published` };
  },
};

export const R2_JOB: JobDef<Ctx> = {
  agent: "roster", id: "R2",
  due: (now) => mytHour(now) === 9,
  run: async ({ db }, now) => {
    const day = addDays(mytDay(now), -1);
    const { shifts, logs, onLeave } = await loadAttendanceDay(db, day);
    const p = attendanceProposal(day, attendanceDay(shifts, logs, onLeave));
    return { proposals: p ? [p] : [], items: shifts.length + logs.length, note: p ? p.summary : `Everyone on the roster clocked in on time on ${day}` };
  },
};

export const R3_JOB: JobDef<Ctx> = {
  agent: "roster", id: "R3",
  due: (now) => mytHour(now) === 10 && weekday(now) === 1,
  run: async ({ db }, now) => {
    const { logs, ot } = await loadUndecided(db);
    const p = undecidedProposal(weekKey(now), mytDay(now), logs, ot);
    return { proposals: p ? [p] : [], items: logs.length + ot.length, note: p ? p.summary : "Every clock-in and overtime request is decided" };
  },
};

export const R4_JOB: JobDef<Ctx> = {
  agent: "roster", id: "R4",
  due: (now) => mytHour(now) === 9 && weekday(now) === 1,
  run: async ({ db, sales }, now) => {
    if (!sales) return { proposals: [], items: 0, status: "failed", issues: ["No sales source handed to the runner"], note: "Needs Office's sales" };
    const start = lastWeekStart(now);
    const outlets = await loadRosterOutlets(db);
    const rows: LabourWeek[] = [];
    // this week, then the 8 before it for each outlet's usual
    const weeks = Array.from({ length: 9 }, (_, i) => new Date(start.getTime() - i * 7 * DAY));
    const hours = await Promise.all(weeks.map((w) => loadHours(db, w, new Date(w.getTime() + 7 * DAY))));
    for (const o of outlets) {
      const per = await Promise.all(weeks.map(async (w, i) => ({ h: hours[i].get(o.id) ?? 0, s: await salesBetween(sales, o.id, w, new Date(w.getTime() + 7 * DAY)) })));
      const past = per.slice(1).map((x) => per1k(x.h, x.s)).filter((x): x is number => x != null && x > 0).sort((a, b) => a - b);
      const median = past.length >= 4 ? past[Math.floor(past.length / 2)] : null;
      rows.push({ outlet: o.name, hours: per[0].h, sales: per[0].s, medianPer1k: median });
    }
    const wk = weekKey(start);
    const p = labourProposal(wk, `week of ${dayWords(wk)}`, rows);
    return { proposals: p ? [p] : [], items: rows.length, note: p ? p.summary : "No hours or sales last week" };
  },
};

export const ROSTER_JOBS = [R1_JOB, R2_JOB, R3_JOB, R4_JOB];
