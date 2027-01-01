// Every job the agents hold, with what the charter's levels are checked
// against (docs/agents/agents-charter.md § 3): its ceiling (how far it may
// ever go, set by how reversible a mistake is), whether an independent
// verifier gates its writes, and the window a promotion needs: low-volume
// jobs a run of clean runs, high-volume jobs a count of items at a rate.
// The facts are each agent's birth kit's; the Agents Leader reads them.
import type { AgentLevel } from "../core/proposal";

export type JobSpec = {
  agent: string;
  id: string;
  name: string;
  /** the highest level the job may ever reach */
  ceiling: AgentLevel;
  /** an independent verifier gates every write (charter: required for L2) */
  verifier: boolean;
  /** how the job proves itself: N clean runs in a row, or N items at a rate */
  window: { kind: "runs"; n: number } | { kind: "items"; n: number; rate: number };
  /** what it needs before it can work on its own (L2), in words; empty when nothing structural is missing */
  missing: string[];
  /**
   * What it needs only to be graded, for L3, not to work (owner, 29 Nov 2026: "anything that hold those jobs at L1 that
   * can be ignored or find a way out, so that dont really depends on human only"): a record people keep that its work
   * is scored against.
   */
  toScore?: string[];
  /**
   * The level it starts at when nothing has been set (owner, 29 Nov 2026: "perhaps we should birth all agent at L2 by
   * default..?"): L2 when its checker exists and nothing structural is missing (startLevel), else its agent's birth level;
   * set here when a job's own case says otherwise.
   */
  startsAt?: AgentLevel;
  /** at L2 and L3, the button the agent presses itself on an item its checker passed (Office's autopilot); none: people still press it */
  go?: string;
  /** "info": it presses only the items that say nothing is off (attention info); a warning stays for people */
  goWhen?: "info";
  /** how far back the autopilot reads its open items, in days (7 when unset): a lesson waits for its 28-day window */
  lookBackDays?: number;
};

export const JOBS: JobSpec[] = [
  // Celsius (18 Dec 2026): each role's jobs join this list as the role is ported from Gosamē (docs/agents/job-catalog.md)
  { agent: "agents-leader", id: "AL2", name: "Scoreboard", ceiling: "L3", verifier: true, window: { kind: "runs", n: 14 }, missing: [] },
  { agent: "agents-leader", id: "AL4", name: "Promotions and fortnightly review", ceiling: "L2", verifier: false, window: { kind: "runs", n: 4 }, missing: [] },
  { agent: "agents-leader", id: "AL5", name: "Corrections into lessons", ceiling: "L3", verifier: true, window: { kind: "runs", n: 28 }, missing: [], go: "approve", goWhen: "info", lookBackDays: 28 },
  // Celsius (30 Dec 2026, Ammar: "continue", writing every job's rules): ceilings from each birth kit; the window is
  // 14 clean runs for a daily job, 4 for a weekly one, 3 for a monthly one. F1, CC1, A1, K1 and B1 have a hard check (A1, K1, B1 from 30 Dec), so
  // every other job says the check it needs. Those start at L1, so nothing moves live.
  { agent: "forecaster", id: "F1", name: "Orders and net sales forecast", ceiling: "L3", verifier: true, window: { kind: "runs", n: 14 }, missing: [], toScore: ["14 days of forecasts scored against what was sold"], startsAt: "L1" },
  { agent: "buyer", id: "B1", name: "Deliveries not received", ceiling: "L3", verifier: true, window: { kind: "runs", n: 14 }, missing: [], startsAt: "L1" },
  { agent: "buyer", id: "B2", name: "Price watch", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "buyer", id: "B3", name: "Short deliveries", ceiling: "L3", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "buyer", id: "B4", name: "Supplier scorecard", ceiling: "L3", verifier: false, window: { kind: "runs", n: 3 }, missing: ["a check that the scorecard ties to the orders and receivings"] },
  { agent: "buyer", id: "B5", name: "One supplier only", ceiling: "L3", verifier: false, window: { kind: "runs", n: 3 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "buyer", id: "B6", name: "Ask the supplier", ceiling: "L1", verifier: true, window: { kind: "runs", n: 14 }, missing: ["the owners' go for messages to suppliers without a person's approval"], startsAt: "L1" },
  { agent: "buyer", id: "B7", name: "Suggest orders", ceiling: "L1", verifier: false, window: { kind: "runs", n: 14 }, missing: ["the owner's go for orders without a person's approval", "full counts finished every week at every outlet"] },
  { agent: "buyer", id: "B8", name: "Read the supplier groups", ceiling: "L1", verifier: true, window: { kind: "runs", n: 14 }, missing: ["sending from 019-785 1512 switched on by an owner"] },
  { agent: "stock-controller", id: "S1", name: "Count check", ceiling: "L2", verifier: false, window: { kind: "runs", n: 28 }, missing: ["a check that each gap ties to the count, receivings, transfers and sales before it is shown", "sales taking stock off the balance, so the expected quantity can be trusted"] },
  { agent: "stock-controller", id: "S2", name: "Count discipline", ceiling: "L3", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "stock-controller", id: "S3", name: "Losses review", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "stock-controller", id: "S4", name: "Transfers not received", ceiling: "L3", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "stock-controller", id: "S5", name: "Use first", ceiling: "L3", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "payables", id: "P1", name: "Paid twice", ceiling: "L2", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that both payments are in the bank feed before a case is shown", "the owners' payment limit (money stays with people until it is set)"] },
  { agent: "payables", id: "P2", name: "Paid over a warning", ceiling: "L2", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that every figure on its card ties to the records before the card is shown", "the owners' payment limit (money stays with people until it is set)"] },
  { agent: "payables", id: "P3", name: "Bills still open", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown", "the owners' payment limit (money stays with people until it is set)"] },
  { agent: "payables", id: "P4", name: "Payments with no bill", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown", "the owners' payment limit (money stays with people until it is set)"] },
  { agent: "roster", id: "R1", name: "Next week's roster", ceiling: "L3", verifier: false, window: { kind: "runs", n: 8 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "roster", id: "R2", name: "Yesterday's attendance", ceiling: "L3", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "roster", id: "R3", name: "Before pay", ceiling: "L2", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown", "the owners' go for anything that touches pay"] },
  { agent: "roster", id: "R4", name: "Labour against sales", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "talent", id: "T1", name: "Onboarding", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "talent", id: "T2", name: "Probation", ceiling: "L2", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "talent", id: "T3", name: "Leavers with no last day", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "talent", id: "T4", name: "Certificates", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "reputation", id: "RP1", name: "Bad reviews with no reply", ceiling: "L2", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that each review is still unanswered on Google before it is shown"] },
  { agent: "reputation", id: "RP2", name: "The week on Google", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "growth", id: "M1", name: "Today's texts", ceiling: "L3", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "growth", id: "M2", name: "What the texts brought back", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that each loop's lift ties to its orders and holdout"] },
  { agent: "growth", id: "M3", name: "Google Maps rank", ceiling: "L3", verifier: false, window: { kind: "runs", n: 3 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
  { agent: "growth", id: "M4", name: "Yesterday's ads", ceiling: "L3", verifier: false, window: { kind: "runs", n: 14 }, missing: ["a check that each campaign's spend ties to the synced Google Ads figures"] },
  { agent: "growth", id: "M5", name: "The week on Google Ads", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that each campaign's spend ties to the synced Google Ads figures"] },
  { agent: "cart-closer", id: "CC1", name: "Learn from each chat", ceiling: "L2", verifier: true, window: { kind: "runs", n: 20 }, missing: [], startsAt: "L2" },
  { agent: "cart-closer", id: "CC2", name: "Closing rate", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that the rate ties to the chats and bookings, test chats left out"] },
  { agent: "analyst", id: "A1", name: "Morning brief", ceiling: "L3", verifier: true, window: { kind: "runs", n: 14 }, missing: [], startsAt: "L1" },
  { agent: "kitchen-planner", id: "K1", name: "Prep list", ceiling: "L3", verifier: true, window: { kind: "runs", n: 14 }, missing: [], toScore: ["the kitchen lead marking lines changed, so the list can be graded"], startsAt: "L1" },
  { agent: "floor-planner", id: "FP1", name: "Serving times", ceiling: "L3", verifier: false, window: { kind: "runs", n: 4 }, missing: ["a check that every figure on its card ties to the records before the card is shown"] },
];

export const jobKey = (agent: string, id: string) => `${agent}/${id}`;

/** Money never runs on its own until the owner sets the limit (charter § 3): these agents' jobs stay at L1 or below. */
export const MONEY_AGENTS = new Set(["payables"]);

/**
 * Where a job starts when nothing has been set (owner, 29 Nov 2026: born at L2 by default): its own startsAt; else L2
 * when an independent checker gates its writes, nothing structural is missing and its ceiling allows it; else null
 * (its agent's birth level, or its birth kit's start, applies). Never above its ceiling; money stays at L1.
 */
export function startLevel(spec: JobSpec | null): AgentLevel | null {
  if (!spec) return null;
  const want = spec.startsAt ?? (spec.verifier && !spec.missing.length && !levelAbove("L2", spec.ceiling) ? "L2" : null);
  if (!want) return null;
  if (MONEY_AGENTS.has(spec.agent) && levelAbove(want, "L1")) return "L1";
  return levelAbove(want, spec.ceiling) ? spec.ceiling : want;
}
export const specOf = (agent: string, id: string) => JOBS.find((j) => j.agent === agent && j.id === id) ?? null;

const ORDER: AgentLevel[] = ["L0", "L1", "L2", "L3"];
export const levelUp = (l: AgentLevel): AgentLevel => ORDER[Math.min(3, ORDER.indexOf(l) + 1)];
export const levelDown = (l: AgentLevel): AgentLevel => ORDER[Math.max(0, ORDER.indexOf(l) - 1)];
export const levelAbove = (a: AgentLevel, b: AgentLevel) => ORDER.indexOf(a) > ORDER.indexOf(b);
