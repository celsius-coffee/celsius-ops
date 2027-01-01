// The Roster agent's checks at Celsius (docs/agents/roster/birth-kit.md).
// Pure: rows in, cards out. Reads are ./load.ts; the schedule is ./jobs.ts.
//
// Office already drafts rosters (schedule generator), closes forgotten
// clock-outs and files overtime requests. What nobody watched: next week's
// roster not out before the week starts, who didn't turn up or came late
// yesterday, attendance and overtime nobody decided before pay, and labour
// hours against sales.
import type { Proposal } from "../core/proposal";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;
const endOfDayMyt = (ymd: string) => new Date(`${ymd}T23:59:59+08:00`).toISOString();
const list = (xs: string[]) => xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`;

// ─── R1 next week's roster ─────────────────────────────────────────────────
// Staff can only plan around a roster they can see. At Celsius rosters are
// made around Monday 00:00 and at most 12 of 66 were out before their week.

export type WeekRoster = { outletId: string; outlet: string; status: "missing" | "draft" | "ai_generated" | "published" | "archived"; shifts: number };

export const NEXT_KEY = (weekStart: string, day: string) => `roster:next:${weekStart}:${day}`;

/** What other agents say about the week, for whoever writes the roster (../links.ts). */
export type WeekHints = { slow?: Map<string, string[]>; expected?: Map<string, { date: string; orders: number }[]> };
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** One line per agent's word on outlets whose roster is still to write. Pure. */
export function hintFacts(weekStart: string, rosters: WeekRoster[], hints: WeekHints): string[] {
  const slow = rosters.filter((r) => hints.slow?.get(r.outlet)?.length);
  const busy = rosters.flatMap((r) => {
    const week = (hints.expected?.get(r.outletId) ?? []).filter((d) => d.date >= weekStart);
    if (week.length < 3) return [];
    const top = week.reduce((a, d) => (d.orders > a.orders ? d : a));
    return [`${r.outlet} ${WEEKDAYS[new Date(`${top.date}T00:00:00Z`).getUTCDay()]} (${Math.round(top.orders)} orders)`];
  });
  return [
    ...(slow.length ? [`Floor planner: half or more of these orders took over 10 min last week, so check peak cover: ${slow.map((r) => `${r.outlet} (${hints.slow!.get(r.outlet)!.join(", ")})`).join("; ")}`] : []),
    ...(busy.length ? [`Forecaster, busiest day it can see so far: ${busy.join(", ")}`] : []),
  ];
}

export function nextWeekProposal(weekStart: string, today: string, rosters: WeekRoster[], hints: WeekHints = {}): Proposal | null {
  const notOut = rosters.filter((r) => r.status !== "published");
  if (!notOut.length) return null;
  const missing = notOut.filter((r) => r.status === "missing" || r.shifts === 0);
  const drafts = notOut.filter((r) => !missing.includes(r));
  return {
    key: NEXT_KEY(weekStart, today), agent: "roster", job: "R1", outletId: null, level: "L1",
    title: `Roster for the week of ${dayWords(weekStart)}`, label: "Roster",
    summary: `${plural(notOut.length, "outlet")} with no published roster for next week`,
    attention: missing.length ? "warn" : "info",
    facts: [
      ...(missing.length ? [`No roster yet: ${list(missing.map((r) => r.outlet))}. Office can draft one from the shift templates`] : []),
      ...drafts.map((r) => `${r.outlet}: drafted (${plural(r.shifts, "shift")}), not published`),
      ...hintFacts(weekStart, notOut, hints),
      "Publish by Friday so staff see their shifts before the weekend",
    ],
    decider: "the outlet manager", actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: endOfDayMyt(today),
    payload: { weekStart, missing: missing.map((r) => r.outletId), drafts: drafts.map((r) => r.outletId) },
  };
}

// ─── R2 yesterday's attendance ─────────────────────────────────────────────

export const LATE_MIN = 10;

export type Shift = { userId: string; name: string; outletId: string; outlet: string; start: string /* ISO */ };
export type ClockIn = { userId: string; name: string; outletId: string; outlet: string; clockIn: string; systemClosed: boolean };

export type OutletDay = { outlet: string; shifts: number; noShows: string[]; late: { name: string; minutes: number }[]; noShift: string[]; systemClosed: string[] };

/** Per outlet: no-shows (a shift, no clock-in, no leave), late over LATE_MIN, clock-ins with no shift, clock-outs the system closed. Pure. */
export function attendanceDay(shifts: Shift[], logs: ClockIn[], onLeave: Set<string>): OutletDay[] {
  const byOutlet = new Map<string, OutletDay>();
  const at = (outlet: string) => byOutlet.get(outlet) ?? byOutlet.set(outlet, { outlet, shifts: 0, noShows: [], late: [], noShift: [], systemClosed: [] }).get(outlet)!;
  const firstIn = new Map<string, ClockIn>();
  for (const l of [...logs].sort((a, b) => a.clockIn.localeCompare(b.clockIn))) if (!firstIn.has(l.userId)) firstIn.set(l.userId, l);
  const shifted = new Set<string>();
  for (const s of [...shifts].sort((a, b) => a.start.localeCompare(b.start))) {
    if (shifted.has(s.userId)) continue; // a split shift is one day's work
    shifted.add(s.userId);
    const o = at(s.outlet);
    o.shifts++;
    const l = firstIn.get(s.userId);
    if (!l) { if (!onLeave.has(s.userId)) o.noShows.push(s.name); continue; }
    const minutes = Math.round((Date.parse(l.clockIn) - Date.parse(s.start)) / 60_000);
    if (minutes > LATE_MIN) o.late.push({ name: s.name, minutes });
  }
  for (const l of firstIn.values()) if (!shifted.has(l.userId)) at(l.outlet).noShift.push(l.name);
  for (const l of logs) if (l.systemClosed) at(l.outlet).systemClosed.push(l.name);
  return [...byOutlet.values()].sort((a, b) => a.outlet.localeCompare(b.outlet));
}

export const ATTENDANCE_KEY = (day: string) => `roster:attendance:${day}`;

export function attendanceProposal(day: string, outlets: OutletDay[]): Proposal | null {
  const off = outlets.filter((o) => o.noShows.length || o.late.length || o.noShift.length || o.systemClosed.length);
  if (!off.length) return null;
  const noShows = off.reduce((a, o) => a + o.noShows.length, 0);
  const late = off.reduce((a, o) => a + o.late.length, 0);
  return {
    key: ATTENDANCE_KEY(day), agent: "roster", job: "R2", outletId: null, level: "L1",
    title: `Attendance, ${dayWords(day)}`, label: "Attendance",
    summary: [noShows ? `${plural(noShows, "no-show")}` : "", late ? `${late} late over ${LATE_MIN} min` : ""].filter(Boolean).join(", ") || "Clock-ins to check",
    attention: noShows ? "warn" : "info",
    facts: off.flatMap((o) => [
      ...(o.noShows.length ? [`${o.outlet}: ${list(o.noShows)} had a shift and didn't clock in, with no leave`] : []),
      ...(o.late.length ? [`${o.outlet} late: ${o.late.sort((a, b) => b.minutes - a.minutes).map((l) => `${l.name} ${l.minutes} min`).join(", ")}`] : []),
      ...(o.noShift.length ? [`${o.outlet}: ${list(o.noShift)} clocked in with no shift on the roster`] : []),
      ...(o.systemClosed.length ? [`${o.outlet}: ${list([...new Set(o.systemClosed)])} didn't clock out; the system closed it, so check the hours`] : []),
    ]),
    factsShown: 6, decider: "the outlet manager", actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: new Date(Date.parse(endOfDayMyt(day)) + 86_400_000).toISOString(),
    payload: { day, noShows, late },
  };
}

// ─── R3 before pay: attendance and overtime nobody decided ─────────────────

export type Undecided = { outlet: string; logs: number; oldest: string };
export type PendingOt = { name: string; hours: number; days: number };

export const UNDECIDED_KEY = (week: string) => `roster:undecided:${week}`;

export function undecidedProposal(week: string, today: string, logs: Undecided[], ot: PendingOt[]): Proposal | null {
  const nLogs = logs.reduce((a, l) => a + l.logs, 0);
  const otHours = Math.round(ot.reduce((a, o) => a + o.hours, 0) * 10) / 10;
  if (!nLogs && !ot.length) return null;
  return {
    key: UNDECIDED_KEY(week), agent: "roster", job: "R3", outletId: null, level: "L1",
    title: "Decide before pay", label: "Before pay",
    summary: [nLogs ? `${plural(nLogs, "clock-in")} not approved` : "", ot.length ? `${otHours} h of overtime waiting` : ""].filter(Boolean).join("; "),
    attention: "warn",
    facts: [
      ...logs.sort((a, b) => b.logs - a.logs).map((l) => `${l.outlet}: ${plural(l.logs, "clock-in")} older than 2 days with no decision, oldest ${dayWords(l.oldest)}`),
      ...ot.sort((a, b) => b.hours - a.hours).map((o) => `${o.name}: ${o.hours} h overtime on ${plural(o.days, "day")} waiting for approval`),
      "Pay counts only approved hours and approved overtime",
    ],
    factsShown: 8, decider: "the outlet manager", actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: endOfDayMyt(today),
    payload: { logs: nLogs, otHours, otPeople: ot.length },
  };
}

// ─── R4 labour against sales ───────────────────────────────────────────────

/** Hours worked per RM 1,000 of net sales above the outlet's own 8-week median by this much is flagged. */
export const LABOUR_OVER_PCT = 15;

export type LabourWeek = { outlet: string; hours: number; sales: number; medianPer1k: number | null };

export const per1k = (hours: number, sales: number) => (sales > 0 ? Math.round((hours / (sales / 1000)) * 10) / 10 : null);

export const LABOUR_KEY = (week: string) => `roster:labour:${week}`;

export function labourProposal(week: string, weekLabel: string, rows: LabourWeek[]): Proposal | null {
  const shown = rows.filter((r) => r.sales > 0 && r.hours > 0);
  if (!shown.length) return null;
  const over = shown.filter((r) => r.medianPer1k && per1k(r.hours, r.sales)! > r.medianPer1k * (1 + LABOUR_OVER_PCT / 100));
  return {
    key: LABOUR_KEY(week), agent: "roster", job: "R4", outletId: null, level: "L1",
    title: `Labour against sales, ${weekLabel}`, label: "Labour",
    summary: over.length ? `${plural(over.length, "outlet")} used more hours per RM 1,000 of sales than usual` : "Hours in line with sales at every outlet",
    attention: over.length ? "warn" : "info",
    facts: shown.map((r) => {
      const now = per1k(r.hours, r.sales)!;
      return `${r.outlet}: ${Math.round(r.hours)} h for RM ${Math.round(r.sales).toLocaleString("en-MY")} of sales, ${now} h per RM 1,000${r.medianPer1k ? ` (usual ${r.medianPer1k})` : ""}`;
    }),
    decider: "the area manager", actions: [{ key: "handled", label: "Seen", primary: true }],
    expiresAt: null,
    payload: { week, over: over.map((r) => r.outlet) },
  };
}
