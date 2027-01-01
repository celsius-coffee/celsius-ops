// How the agents use each other's work (Ammar, 2 Jan 2027: "link each other").
// Two kinds of link:
//   - a fact another agent already found goes onto this agent's card or draft;
//   - the Forecaster's numbers change a plan, but only at an outlet where they
//     have proven better than last week's same day (trustOf). Until then, and
//     whenever the Forecaster is paused or today's forecast is missing, each
//     agent keeps its own method (docs/agents/forecaster/birth-kit.md § ladder).
// A link never stops the agent reading it: what can't be read counts as nothing said.
import type { PrismaClient } from "@prisma/client";
import type { ForecastSales } from "./forecaster/load";
import type { RoleKey } from "./roles";
import { proposalsByJob } from "./core/store";
import { addDays, mytDay, mytStart } from "./core/time";

type Db = Pick<PrismaClient, "$queryRaw" | "$executeRaw">;
const DAY = 86_400_000;

/** Every link, for the colony page. `horizon`: it runs on the forecast, and is judged that many days ahead. */
export const LINKS: { from: RoleKey; to: RoleKey; what: string; horizon?: 1 | 7 }[] = [
  { from: "stock-controller", to: "buyer", what: "Counts it doubts are marked on the suggested order" },
  { from: "buyer", to: "payables", what: "Short deliveries show on the open bill, so you pay only for what arrived" },
  { from: "floor-planner", to: "roster", what: "Outlets serving slowly are named with next week's roster" },
  { from: "floor-planner", to: "reputation", what: "Slow service last week shows beside that outlet's bad reviews" },
  { from: "forecaster", to: "kitchen-planner", what: "Prep follows the orders expected today", horizon: 1 },
  { from: "forecaster", to: "analyst", what: "The morning brief says how many orders to expect today", horizon: 1 },
  { from: "forecaster", to: "buyer", what: "Suggested orders follow the week expected", horizon: 7 },
  { from: "forecaster", to: "roster", what: "Next week's busiest day shows with the roster", horizon: 7 },
];

// ─── The Forecaster's numbers ──────────────────────────────────────────────

/** Scored days an outlet's forecast needs, judged on the latest this many weeks. */
export const TRUST_DAYS = 14;
const TRUST_WINDOW_DAYS = 28;
/** Share of days that must have landed inside its range (it aims for 80%). */
export const TRUST_IN_RANGE = 0.7;

export type Score = { actual: number; forecast: number; baseline: number | null; inRange: boolean };
export type Trust = { ok: boolean; days: number; missPct: number | null; lastWeekMissPct: number | null };

/** Whether one outlet's forecast may be used: enough scored days, closer than last week's same day, honest ranges. Pure. */
export function trustOf(scores: Score[]): Trust {
  const s = scores.filter((x): x is Score & { baseline: number } => x.baseline != null);
  const sold = s.reduce((a, x) => a + x.actual, 0);
  const off = (f: (x: Score & { baseline: number }) => number) => (sold > 0 ? s.reduce((a, x) => a + Math.abs(x.actual - f(x)), 0) / sold : null);
  const miss = off((x) => x.forecast), last = off((x) => x.baseline);
  const inRange = s.length ? s.filter((x) => x.inRange).length / s.length : 0;
  const pct = (x: number | null) => (x == null ? null : Math.round(x * 1000) / 10);
  return { ok: s.length >= TRUST_DAYS && miss != null && last != null && miss < last && inRange >= TRUST_IN_RANGE, days: s.length, missPct: pct(miss), lastWeekMissPct: pct(last) };
}

/** Each outlet's record at a horizon (1 = the day itself, 7 = six days before), by outlet id. */
export async function loadTrust(db: Db, horizon: 1 | 7, now: Date): Promise<Map<string, Trust>> {
  const rows = await db.$queryRaw<{ outlet_id: string; actual: number; forecast: number; baseline: number | null; in_range: boolean }[]>`
    select outlet_id, actual::float as actual, forecast::float as forecast, baseline::float as baseline, in_range
    from forecast_score where measure = 'demand' and horizon = ${horizon} and for_date >= (${mytDay(now)}::date - ${TRUST_WINDOW_DAYS}::int)`;
  const by = new Map<string, Score[]>();
  for (const r of rows) by.set(r.outlet_id, [...(by.get(r.outlet_id) ?? []), { actual: r.actual, forecast: r.forecast, baseline: r.baseline, inRange: r.in_range }]);
  return new Map([...by].map(([id, s]) => [id, trustOf(s)]));
}

export type Expected = { date: string; orders: number };

/** This morning's forecast, day by day, for the outlets that have earned it. Empty when none has, or it can't be read. */
export async function trustedForecast(db: Db, horizon: 1 | 7, now: Date): Promise<Map<string, Expected[]>> {
  const out = new Map<string, Expected[]>();
  try {
    const ok = [...(await loadTrust(db, horizon, now))].filter(([, t]) => t.ok).map(([id]) => id);
    if (!ok.length) return out;
    const today = mytDay(now);
    const rows = await db.$queryRaw<{ outlet_id: string; day: string; orders: number }[]>`
      select distinct on (r.outlet_id, r.for_date) r.outlet_id, to_char(r.for_date, 'YYYY-MM-DD') as day, l.point::float as orders
      from forecast_run r join forecast_line l on l.run_id = r.id and l.measure = 'demand' and l.hour is null and l.dish is null
      where r.published and r.outlet_id = any(${ok}::text[]) and r.for_date >= ${today}::date and r.made_at >= ${mytStart(today)}
      order by r.outlet_id, r.for_date, r.made_at desc`;
    for (const r of rows) out.set(r.outlet_id, [...(out.get(r.outlet_id) ?? []), { date: r.day, orders: r.orders }]);
  } catch (e) {
    console.error("[agents] the forecast could not be read, own method used:", (e as Error)?.message ?? e);
    return new Map();
  }
  return out;
}

/** How far a forecast may move a plan, either way. */
export const MAX_MOVE = 0.3;
/** Expected against usual, kept within MAX_MOVE; 1 when either is missing. Pure. */
export function moveOf(expected: number, usual: number): number {
  if (!(expected > 0) || !(usual > 0)) return 1;
  return Math.round(Math.min(1 + MAX_MOVE, Math.max(1 - MAX_MOVE, expected / usual)) * 100) / 100;
}
/** 1.12 → "12% more", 0.9 → "10% fewer" (orders) or "10% less" (amounts) */
export const moveWords = (m: number, under = "fewer") => `${Math.round(Math.abs(m - 1) * 100)}% ${m > 1 ? "more" : under}`;

/** Orders taken at an outlet on a Malaysian day. */
export async function ordersOn(sales: ForecastSales, outletId: string, day: string): Promise<number> {
  const from = mytStart(day);
  return (await sales.sales(outletId, from, new Date(from.getTime() + DAY - 1))).reduce((a, r) => a + r.units, 0);
}

/** The coming 7 days against a usual week (the last 4), at each outlet whose week-ahead forecast is trusted. */
export async function weekMoves(db: Db, sales: ForecastSales, now: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const today = mytDay(now);
  for (const [id, days] of await trustedForecast(db, 7, now)) {
    if (days.length < 7) continue;
    try {
      const sold = (await sales.sales(id, mytStart(addDays(today, -28)), new Date(mytStart(today).getTime() - 1))).reduce((a, r) => a + r.units, 0);
      out.set(id, moveOf(days.slice(0, 7).reduce((a, d) => a + d.orders, 0), sold / 4));
    } catch (e) {
      console.error("[agents] usual week could not be read:", (e as Error)?.message ?? e);
    }
  }
  return out;
}

// ─── What another agent already found ──────────────────────────────────────

/** The Floor planner's latest week: the slow channels ("QR table") by outlet name. Nothing when its last card is over 8 days old. */
export async function slowService(db: Db, now: Date): Promise<Map<string, string[]>> {
  const p = (await proposalsByJob(db, "floor-planner", "FP1", new Date(now.getTime() - 8 * DAY)))?.[0];
  const out = new Map<string, string[]>();
  for (const s of (p?.payload as { slow?: string[] } | undefined)?.slow ?? []) {
    const at = s.lastIndexOf(":");
    out.set(s.slice(0, at), [...(out.get(s.slice(0, at)) ?? []), s.slice(at + 1)]);
  }
  return out;
}

/** What the Buyer found missing from deliveries in the last 90 days, in RM by order number. */
export async function shortByOrder(db: Db, now: Date): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const p of (await proposalsByJob(db, "buyer", "B3", new Date(now.getTime() - 90 * DAY))) ?? []) {
    const d = p.payload as { orderNumber?: string; shortRm?: number } | undefined;
    if (d?.orderNumber && d.shortRm) out.set(d.orderNumber, (out.get(d.orderNumber) ?? 0) + d.shortRm);
  }
  return out;
}

/** Why the Stock controller doubts an item's count, from its count card (S1); null when it doesn't. An item counted higher than expected is no reason to hold an order. Pure. */
export function countDoubt(payload: unknown, productId: string): string | null {
  const d = payload as { slips?: string[]; gaps?: { productId: string; gap: number }[] } | undefined;
  if (d?.slips?.includes(productId)) return "Stock controller: likely a unit slip in this count, so recount before approving.";
  const gap = d?.gaps?.find((g) => g.productId === productId)?.gap ?? 0;
  return gap < 0 ? `Stock controller: the records expected ${Math.round(-gap).toLocaleString("en-MY")} more, so check the shelf before approving.` : null;
}
