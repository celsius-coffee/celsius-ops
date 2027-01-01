// The Analyst's morning brief at Celsius (docs/agents/analyst/birth-kit.md).
// Pure: rows in, one card out. Reads and the schedule are ./jobs.ts.
//
// Today the owner gets up to three separate Telegram messages at 9 AM (six on
// a Monday) and the overview agent ran 451 times without saying anything.
// The brief is one card at 6 AM: yesterday's sales by outlet against the same
// weekday of the four weeks before, and what the agents have waiting.
import type { Proposal } from "../core/proposal";
import { cleanText, isAmount } from "../core/checks";

const rm = (n: number) => `RM ${Math.round(n).toLocaleString("en-MY")}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (ymd: string) => `${DAYS[new Date(`${ymd}T00:00:00Z`).getUTCDay()]} ${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;

/** A day this far off its usual is called out. */
export const OFF_PCT = 15;

export type OutletDay = { outlet: string; sales: number; orders: number; usualSales: number | null; usualOrders: number | null; /** orders the Forecaster expects today, where trusted */ expectedToday?: number };
export type Waiting = { agent: string; open: number; urgent: number; top: string[] };

export const median = (xs: number[]) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const pct = (now: number, usual: number | null) => (usual && usual > 0 ? Math.round(((now - usual) / usual) * 100) : null);

export const BRIEF_KEY = (day: string) => `analyst:brief:${day}`;

export function briefProposal(day: string, today: string, outlets: OutletDay[], waiting: Waiting[], expected = outlets.length): Proposal {
  const trading = outlets.filter((o) => o.sales > 0 || (o.usualSales ?? 0) > 0).sort((a, b) => b.sales - a.sales);
  const total = trading.reduce((a, o) => a + o.sales, 0);
  const usual = trading.every((o) => o.usualSales != null) ? trading.reduce((a, o) => a + (o.usualSales ?? 0), 0) : null;
  const totalPct = pct(total, usual);
  const off = trading.filter((o) => { const p = pct(o.sales, o.usualSales); return p != null && Math.abs(p) >= OFF_PCT; });
  const urgent = waiting.reduce((a, w) => a + w.urgent, 0);
  const open = waiting.reduce((a, w) => a + w.open, 0);
  return {
    key: BRIEF_KEY(day), agent: "analyst", job: "A1", outletId: null, level: "L1",
    title: `Morning brief, ${dayWords(day)}`, label: "Morning brief",
    summary: `${rm(total)} net sales${totalPct != null ? `, ${totalPct >= 0 ? "+" : ""}${totalPct}% on a usual ${DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}` : ""}; ${plural(open, "card")} waiting${urgent ? `, ${urgent} urgent` : ""}`,
    attention: urgent ? "warn" : "info",
    facts: [
      ...trading.map((o) => {
        const p = pct(o.sales, o.usualSales);
        const avg = o.orders ? o.sales / o.orders : 0;
        return `${o.outlet}: ${rm(o.sales)}, ${plural(o.orders, "order")}, ${rm(avg)} an order${p != null ? ` (${p >= 0 ? "+" : ""}${p}% on its usual ${rm(o.usualSales!)})` : ""}${o.sales === 0 ? ". No sales recorded: check the till and the sales feed" : ""}`;
      }),
      ...(trading.some((o) => o.expectedToday) ? [`Expected today (Forecaster): ${trading.filter((o) => o.expectedToday).map((o) => `${o.outlet} ${plural(Math.round(o.expectedToday!), "order")}`).join(", ")}`] : []),
      ...waiting.filter((w) => w.open).sort((a, b) => b.urgent - a.urgent || b.open - a.open).map((w) =>
        `${w.agent}: ${plural(w.open, "card")} waiting${w.urgent ? `, ${w.urgent} urgent` : ""}${w.top.length ? ` (${w.top.join("; ")})` : ""}`),
    ],
    factsShown: 8, decider: "the owner",
    actions: [{ key: "read", label: "Read", primary: true }],
    expiresAt: new Date(`${today}T23:59:59+08:00`).toISOString(),
    payload: { day, today, total, usual, off: off.map((o) => o.outlet), open, urgent, expected, rows: outlets.map((o) => ({ outlet: o.outlet, sales: o.sales, orders: o.orders })) },
  };
}

/**
 * A1's hard checks (kit: "every number matches Office's sales page; no outlet missing"): every outlet Office lists is
 * on the brief, the total is the sum of the outlets, every figure is a real amount, and the day is yesterday.
 */
export function verifyBrief(p: Proposal): string[] {
  const d = p.payload as { day?: string; today?: string; total?: number; expected?: number; rows?: { outlet: string; sales: number; orders: number }[] } | undefined;
  if (!d?.rows || d.expected == null) return ["the brief carries no outlet rows to check"];
  const out = cleanText(p);
  if (d.rows.length < d.expected) out.push(`${d.expected - d.rows.length} of Office's ${d.expected} outlets missing from the brief`);
  const bad = d.rows.filter((r) => !isAmount(r.sales) || !isAmount(r.orders)).map((r) => r.outlet);
  if (bad.length) out.push(`sales or orders not a real amount for ${bad.join(", ")}`);
  const sum = d.rows.filter((r) => isAmount(r.sales)).reduce((a, r) => a + r.sales, 0);
  if (!isAmount(d.total) || Math.abs(sum - d.total) > 0.01) out.push(`the total (${d.total}) is not the sum of the outlets (${Math.round(sum * 100) / 100})`);
  if (d.today && d.day) {
    const y = new Date(Date.parse(`${d.today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    if (d.day !== y) out.push(`the brief is for ${d.day}, not yesterday (${y})`);
  }
  return out;
}
