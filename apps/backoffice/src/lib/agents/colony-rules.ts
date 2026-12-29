// The colony's arithmetic (./colony.ts), pure so it can be tested. Ported from
// Gosamē's lib/colony/team-rules.ts: the next review day, where an agent sits
// on the Agents Leader's rubric (autonomy up, result across), and what became
// of a review card.
import { reviewDue } from "@celsius/agents/src/agents-leader/jobs-al";
import type { RoleKey } from "@celsius/agents/src/roles";

const DAY = 86_400_000;
export const LEVEL_INDEX: Record<string, number> = { L0: 0, L1: 1, L2: 2, L3: 3 };

const ymd = (t: number) => new Date(t + 8 * 3_600_000).toISOString().slice(0, 10);

/** The next review day (today when it is one): the Monday the Agents Leader writes its cards (reviewDue). */
export function nextReviewDay(now = new Date()): string {
  const first = Date.parse(`${ymd(now.getTime())}T00:05:00+08:00`);
  // 21 days covers the longest gap, the turn of a 53-week year
  for (let d = 0; d <= 21; d++) if (reviewDue(new Date(first + d * DAY))) return ymd(first + d * DAY);
  return ymd(first);
}

/** The week of its training an agent is in: 1 in the seven days from the day it was born. */
export function trainingWeek(bornOn: string, now = new Date()): number {
  return Math.max(1, Math.floor((now.getTime() - Date.parse(`${bornOn}T00:00:00+08:00`)) / (7 * DAY)) + 1);
}

/**
 * The rubric's autonomy axis, 0-100: the level its jobs have earned (L0 0-25 …
 * L3 75-100), weighted by their work, and within the band how far they are
 * toward the next level. It never reaches the next band before a promotion.
 */
export function autonomyOf(jobs: { level: string; ceiling: string; items: number; cleanRuns: number; window: number | null }[]): number {
  if (!jobs.length) return 0;
  const weight = (j: { items: number }) => Math.max(1, j.items);
  const toward = (j: (typeof jobs)[number]) => (j.level === j.ceiling ? 0.96 : j.window ? Math.min(0.96, j.cleanRuns / j.window) : 0);
  const total = jobs.reduce((s, j) => s + weight(j), 0);
  const at = jobs.reduce((s, j) => s + ((LEVEL_INDEX[j.level] ?? 0) + toward(j)) * weight(j), 0) / total;
  return Math.round(Math.min(99, at * 25));
}

/** Provisional result, 0-100, until outcomes are recorded: runs that finished clean, and work kept as it was. Null with no runs. */
export function resultOf(r: { runs: number; ok: number; scored: number; material: number }): number | null {
  if (!r.runs) return null;
  const kept = r.scored ? 1 - r.material / r.scored : 1;
  return Math.round((r.ok / r.runs) * kept * 100);
}

/** What became of a review card, in words. */
export function reviewStatus(status: string, action: string | null, promotes: boolean): { words: string; tone: "warn" | "ok" | "neutral" } {
  if (status === "open" || status === "held") return { words: "Waiting for you", tone: "warn" };
  if (status === "expired") return { words: "Not answered", tone: "neutral" };
  if (action === "approve") return { words: "Approved", tone: "ok" };
  return { words: promotes ? "Held" : "Seen", tone: "neutral" };
}

/**
 * The team by how close the work is: roles whose work hands straight to each
 * other, in the order it flows. The Agents Leader manages all of them and sits
 * in none. Every other role is in exactly one group (tested).
 */
export const ROLE_GROUPS: { name: string; flow: string; roles: RoleKey[]; meets: string | null }[] = [
  { name: "Data and insight", flow: "forecasts and the morning brief", roles: ["forecaster", "analyst"], meets: "Every group can plan from its numbers" },
  { name: "Kitchen and supply", flow: "prep, stock and orders", roles: ["kitchen-planner", "stock-controller", "buyer"], meets: "What it preps and stocks is what the floor can sell" },
  { name: "Floor and customers", flow: "the wait, the review, the next visit", roles: ["floor-planner", "reputation", "growth", "cart-closer"], meets: "Busy hours on the floor are the shifts the Roster fills" },
  { name: "People", flow: "joining, the roster and hours", roles: ["talent", "roster"], meets: "Hours worked go into the books" },
  { name: "Money", flow: "bills, payments and the books", roles: ["payables", "controller"], meets: null },
  { name: "Running the outlets", flow: "checklists, standards and the scoreboard", roles: ["ops-coach"], meets: null },
];
