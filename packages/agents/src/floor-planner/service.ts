// The Floor planner's checks at Celsius (docs/agents/floor-planner/birth-kit.md).
// Pure: rows in, cards out. Reads and the schedule are ./jobs.ts.
//
// A coffee bar's floor is the counter, the QR tables and the pickup shelf.
// What a customer feels is the wait from paying to getting it. About 41-61%
// of orders take over 10 minutes by Office's own taps, and QR and Grab orders
// are slowest; nobody reads it week to week.
import type { Proposal } from "../core/proposal";

/** The wait a customer should not exceed, from order to served or ready. */
export const SERVE_TARGET_MIN = 10;

export type ServeRow = { outlet: string; channel: string; orders: number; medianMin: number; overPct: number; lunchOverPct: number | null };

export const SERVICE_KEY = (week: string) => `floor:service:${week}`;

export function serviceProposal(week: string, weekLabel: string, rows: ServeRow[], failed: { outlet: string; n: number; rm: number }[]): Proposal | null {
  const shown = rows.filter((r) => r.orders >= 20);
  if (!shown.length) return null;
  const slow = shown.filter((r) => r.overPct >= 50);
  const byOutlet = new Map<string, ServeRow[]>();
  for (const r of shown) byOutlet.set(r.outlet, [...(byOutlet.get(r.outlet) ?? []), r]);
  return {
    key: SERVICE_KEY(week), agent: "floor-planner", job: "FP1", outletId: null, level: "L1",
    title: `Serving times, ${weekLabel}`, label: "Service",
    summary: slow.length
      ? `Half or more of orders over ${SERVE_TARGET_MIN} min: ${slow.map((r) => `${r.outlet} ${r.channel}`).join(", ")}`
      : `Most orders served within ${SERVE_TARGET_MIN} min`,
    attention: slow.length ? "warn" : "info",
    facts: [
      ...[...byOutlet].sort((a, b) => a[0].localeCompare(b[0])).map(([o, rs]) =>
        `${o}: ${rs.sort((a, b) => b.orders - a.orders).map((r) => `${r.channel} ${r.medianMin} min, ${r.overPct}% over ${SERVE_TARGET_MIN}${r.lunchOverPct != null ? ` (${r.lunchOverPct}% at 12-2 PM)` : ""}`).join("; ")}`),
      ...failed.filter((f) => f.n > 0).map((f) => `${f.outlet}: ${f.n} app or QR orders failed (RM ${Math.round(f.rm).toLocaleString("en-MY")}); check whether customers paid and got nothing`),
      "Times start when the order is placed and stop when staff tap served or ready; late taps read as slow",
    ],
    decider: "the area manager", actions: [{ key: "handled", label: "Seen", primary: true }],
    expiresAt: null, payload: { week, slow: slow.map((r) => `${r.outlet}:${r.channel}`) },
  };
}
