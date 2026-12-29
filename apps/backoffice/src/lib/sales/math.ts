// The sums behind Today and Sales. Pure: takes the rows of lib/sales/cells.ts
// and gives totals, comparisons, the forecast. Money is RM, days are Malaysia
// dates (YYYY-MM-DD).
import { addDaysMYT, dowMYT, endOfMonthMYT, startOfMonthMYT } from "@celsius/shared";

export type Channel = "pos" | "qr" | "app" | "grab" | "other";
export const CHANNELS: { key: Channel; label: string }[] = [
  { key: "pos", label: "POS" },
  { key: "qr", label: "Table QR" },
  { key: "app", label: "Pickup app" },
  { key: "grab", label: "Grab" },
  { key: "other", label: "Old delivery apps" },
];

export type SalesCell = {
  outletId: string; day: string; hour: number; channel: Channel;
  /** rung up at or before the time of day being compared */
  early: boolean;
  orders: number; sales: number; items: number; memberOrders: number; memberSales: number;
  /** orders with a serving time, and those served within 15 minutes */
  timed: number; fast: number;
};

export type Sum = Pick<SalesCell, "orders" | "sales" | "items" | "memberOrders" | "memberSales" | "timed" | "fast">;
const KEYS = ["orders", "sales", "items", "memberOrders", "memberSales", "timed", "fast"] as const;
export const zero = (): Sum => ({ orders: 0, sales: 0, items: 0, memberOrders: 0, memberSales: 0, timed: 0, fast: 0 });

export function sum(cells: readonly Sum[], over = 1): Sum {
  const t = zero();
  for (const c of cells) for (const k of KEYS) t[k] += c[k];
  if (over !== 1) for (const k of KEYS) t[k] /= over;
  return t;
}

export const per = (a: number, b: number): number | null => (b > 0 ? a / b : null);
/** Change in percent, or null when there is nothing to compare with. */
export const change = (now: number | null, before: number | null): number | null =>
  now == null || before == null || before === 0 ? null : (now / before - 1) * 100;

export const shortOutlet = (name: string) => name.replace(/^Celsius Coffee\s+/i, "");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const dayMonth = (d: string) => `${Number(d.slice(8))} ${MON[Number(d.slice(5, 7)) - 1]}`;
export const monthName = (d: string) => MON[Number(d.slice(5, 7)) - 1];
export const rangeText = (from: string, to: string) =>
  from === to ? dayMonth(from) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))} to ${dayMonth(to)}` : `${dayMonth(from)} to ${dayMonth(to)}`;

// ─── Today ───────────────────────────────────────────────────────────────

export type TodayCompare = "week" | "yesterday" | "average";
export type Ref = { days: string[]; label: string; short: string };

export type TodayDay = "today" | "yesterday";
/** The day Today shows. Before opening there is nothing to see yet, so it opens on yesterday unless today is asked for. */
export const pickDay = (asked: string | null, hour: number): TodayDay =>
  asked === "today" || asked === "yesterday" ? asked : hour < OPEN_HOUR ? "yesterday" : "today";

/** The day (or days) the shown day is read against. A finished day names its reference by date: "last Tuesday" could mean yesterday. */
export function todayRef(compare: TodayCompare, today: string, finished = false): Ref {
  const dow = DAYS[dowMYT(today)];
  if (finished && compare !== "average") {
    const d = addDaysMYT(today, compare === "yesterday" ? -1 : -7);
    return { days: [d], label: `${DAYS[dowMYT(d)]}, ${dayMonth(d)}`, short: dayMonth(d) };
  }
  if (compare === "yesterday") return { days: [addDaysMYT(today, -1)], label: "Yesterday", short: "Yesterday" };
  if (compare === "average") return { days: [7, 14, 21, 28].map((n) => addDaysMYT(today, -n)), label: `Average ${dow}`, short: `Avg ${dow.slice(0, 3)}` };
  return { days: [addDaysMYT(today, -7)], label: `Last ${dow}`, short: `Last ${dow.slice(0, 3)}` };
}

export const OPEN_HOUR = 7;
export const CLOSE_HOUR = 24;

/** Sales added up hour by hour: today until now, and the reference to closing. */
export function dayLine(todayCells: SalesCell[], refCells: SalesCell[], refDays: number, clockHour: number) {
  const run = (cells: SalesCell[], over: number) => {
    let c = 0;
    const out: number[] = [];
    for (let h = OPEN_HOUR; h < CLOSE_HOUR; h++) {
      c += cells.filter((x) => (h === OPEN_HOUR ? x.hour <= h : x.hour === h)).reduce((s, x) => s + x.sales, 0) / over;
      out.push(c);
    }
    return out;
  };
  const before = run(refCells, Math.max(1, refDays));
  const now = run(todayCells, 1).slice(0, Math.max(0, Math.min(clockHour, CLOSE_HOUR - 1) - OPEN_HOUR + 1));
  return { from: OPEN_HOUR, now, before };
}

/** Where today is heading: today so far, grown the way the reference day grew. Null too early to say. */
export function heading(soFar: number, refSoFar: number, refFull: number): number | null {
  if (soFar <= 0 || refSoFar <= 0 || refSoFar < refFull * 0.1) return null;
  return (soFar * refFull) / refSoFar;
}

// ─── Sales ───────────────────────────────────────────────────────────────

export type SalesPeriod = "today" | "yesterday" | "last7" | "last30" | "month" | "lastmonth" | "custom";
export const SALES_PERIODS: { key: SalesPeriod; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "last7", label: "Last 7 days" },
  { key: "last30", label: "Last 30 days" },
  { key: "month", label: "This month" },
  { key: "lastmonth", label: "Last month" },
  { key: "custom", label: "Custom dates" },
];
export type Range = { from: string; to: string };
export type PeriodPair = { cur: Range; prev: Range; prevLabel: string; short: string; live: boolean };

export const daysIn = (r: Range) => Math.round((Date.parse(`${r.to}T00:00:00Z`) - Date.parse(`${r.from}T00:00:00Z`)) / 86_400_000) + 1;
export const listDays = (r: Range) => Array.from({ length: daysIn(r) }, (_, i) => addDaysMYT(r.from, i));

export function salesPeriod(period: SalesPeriod, today: string, custom?: Range): PeriodPair {
  const make = (cur: Range, prev: Range, prevLabel: string, short: string): PeriodPair => ({ cur, prev, prevLabel, short, live: cur.to === today });
  const back = (r: Range, n: number): Range => ({ from: addDaysMYT(r.from, -n), to: addDaysMYT(r.to, -n) });
  const week = (d: string, live: boolean) => {
    const dow = DAYS[dowMYT(d)];
    return make({ from: d, to: d }, { from: addDaysMYT(d, -7), to: addDaysMYT(d, -7) }, live ? `last ${dow} by this time` : `the ${dow} before`, live ? `Last ${dow.slice(0, 3)}` : "Before");
  };
  if (period === "today") return week(today, true);
  if (period === "yesterday") return week(addDaysMYT(today, -1), false);
  if (period === "month" || period === "lastmonth") {
    const from = period === "month" ? startOfMonthMYT(today) : startOfMonthMYT(addDaysMYT(startOfMonthMYT(today), -1));
    const cur = { from, to: period === "month" ? today : endOfMonthMYT(from) };
    const pFrom = startOfMonthMYT(addDaysMYT(from, -1));
    const pEnd = endOfMonthMYT(pFrom);
    const same = addDaysMYT(pFrom, daysIn(cur) - 1);
    const prev = { from: pFrom, to: period === "lastmonth" || same > pEnd ? pEnd : same };
    return make(cur, prev, rangeText(prev.from, prev.to), monthName(pFrom));
  }
  let cur: Range;
  if (period === "custom" && custom) cur = custom.from <= custom.to ? custom : { from: custom.to, to: custom.from };
  else cur = { from: addDaysMYT(today, period === "last30" ? -29 : -6), to: today };
  if (cur.to > today) cur = { from: cur.from > today ? today : cur.from, to: today };
  const n = daysIn(cur);
  return make(cur, back(cur, n), n === 1 ? "the day before" : `the ${n} days before`, "Before");
}

/** Drop the part of the last day before that today has not reached yet. */
export const likeForLike = (cells: SalesCell[], p: PeriodPair) => (p.live ? cells.filter((c) => c.day !== p.prev.to || c.early) : cells);

export type Point = { key: string; sales: number; orders: number };
export type Group = Sum & {
  days: number;
  /** hours with at least one order, counted per outlet */
  openHours: number;
  byDay: Point[];
  byHour: Point[];
  byChannel: Point[];
  byOutlet: Point[];
  /** weekday (Monday first) × hour, sales on an average such day */
  heat: number[][];
};

const points = (cells: SalesCell[], keys: string[], of: (c: SalesCell) => string): Point[] => {
  const m = new Map(keys.map((k) => [k, { key: k, sales: 0, orders: 0 }]));
  for (const c of cells) {
    const p = m.get(of(c));
    if (p) { p.sales += c.sales; p.orders += c.orders; }
  }
  return [...m.values()];
};

export function group(cells: SalesCell[], range: Range, outletIds: string[]): Group {
  const days = listDays(range);
  const heat = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const seen = Array<number>(7).fill(0);
  for (const d of days) seen[(dowMYT(d) + 6) % 7]++;
  for (const c of cells) heat[(dowMYT(c.day) + 6) % 7][c.hour] += c.sales;
  return {
    ...sum(cells),
    days: days.length,
    openHours: new Set(cells.filter((c) => c.orders > 0).map((c) => `${c.outletId}|${c.day}|${c.hour}`)).size,
    byDay: points(cells, days, (c) => c.day),
    byHour: points(cells, Array.from({ length: 24 }, (_, h) => String(h)), (c) => String(c.hour)),
    byChannel: points(cells, CHANNELS.map((c) => c.key), (c) => c.channel),
    byOutlet: points(cells, outletIds, (c) => c.outletId),
    heat: heat.map((r, i) => r.map((v) => (seen[i] ? v / seen[i] : 0))),
  };
}

/** Why sales moved: each channel's change in orders at the old spend per order, then the change in spend. Adds up exactly. */
export function whyChanged(now: Group, before: Group): { label: string; amount: number }[] {
  const old = per(before.sales, before.orders) ?? 0;
  const steps = CHANNELS.map((c, i) => ({ label: c.label, amount: (now.byChannel[i].orders - before.byChannel[i].orders) * old, any: now.byChannel[i].orders + before.byChannel[i].orders > 0 }))
    .filter((s) => s.any).map(({ label, amount }) => ({ label, amount }));
  const rest = now.sales - before.sales - steps.reduce((s, x) => s + x.amount, 0);
  return [...steps, { label: "Spend", amount: rest }];
}

export type DayTotal = { day: string; outletId: string; sales: number; orders: number };

/** Whole weeks ending `lastDay`, oldest first. */
export function weeks(trend: DayTotal[], lastDay: string, n: number): { end: string; sales: number }[] {
  return Array.from({ length: n }, (_, i) => {
    const e = addDaysMYT(lastDay, -7 * (n - 1 - i)), s = addDaysMYT(e, -6);
    return { end: e, sales: trend.filter((t) => t.day >= s && t.day <= e).reduce((a, t) => a + t.sales, 0) };
  });
}

/** The next seven days from the last four of each weekday, newest counted most (4, 3, 2, 1). */
export function nextWeek(trend: DayTotal[], today: string): { day: string; sales: number }[] {
  const by = new Map<string, number>();
  for (const t of trend) by.set(t.day, (by.get(t.day) ?? 0) + t.sales);
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDaysMYT(today, i + 1);
    let s = 0, w = 0;
    let past = addDaysMYT(day, -7);
    while (past >= today) past = addDaysMYT(past, -7);
    for (let k = 0; k < 4; k++, past = addDaysMYT(past, -7)) {
      const v = by.get(past);
      if (v != null && v > 0) { s += v * (4 - k); w += 4 - k; }
    }
    return { day, sales: w ? s / w : 0 };
  });
}
