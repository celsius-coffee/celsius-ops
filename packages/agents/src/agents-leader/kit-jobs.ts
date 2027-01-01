// Every job each Celsius agent's birth kit names (docs/agents/<role>/birth-kit.md
// § 2): its name, its ceiling, when it runs and what it is measured by, for
// the agents pages and the Agents Leader. Copied from the kits on 23 Dec 2026;
// a kit change is copied here with it. The Agents Leader's own JOBS specs
// (./jobs.ts) win where both name a job. A job a kit names that has no code
// yet shows as planned (the runner's job list, ../jobs.ts, is what runs).
import type { AgentLevel } from "../core/proposal";

export type KitJob = {
  name: string;
  ceiling: AgentLevel;
  /** when it runs, as the kit says it (Malaysia time) */
  when: string;
  /** what its work is measured by (charter § 2.2) */
  accept: string;
  /** the level the job starts at when its agent is born, where the kit sets one apart from the agent's birth level */
  start?: AgentLevel;
};

export const KIT_JOBS: Record<string, Record<string, KitJob>> = {
  "agents-leader": {
    AL2: { name: "Scoreboard", ceiling: "L3", when: "daily 5 AM", accept: "Every number reconciles to the run and decision records; a job with nothing recorded says so, never a made-up number" },
    AL4: { name: "Promotions and fortnightly review", ceiling: "L2", when: "daily 6 AM; the review every other Monday", accept: "Every promotion meets its job's written conditions and comes with Undo" },
    AL5: { name: "Corrections into lessons", ceiling: "L3", when: "daily 4 AM", accept: "Every correction classified within a day; each lesson cites its source" },
  },
  "forecaster": {
    F1: { name: "Orders and net sales forecast, 7 days by hour", ceiling: "L3", when: "daily, 5:00 AM", accept: "Over 14 days, daily orders ≤ 8% off and net sales ≤ 10% off; beats the same weekday last week; actuals inside the range ~80% of the time" },
    F2: { name: "Units per product, 7 days", ceiling: "L3", when: "daily", accept: "Top 10 products ≤ 15% off over 14 days" },
    F3: { name: "13-week outlook", ceiling: "L3", when: "Mondays", accept: "The range holds the actual week ~80% of the time" },
    F4: { name: "Morning scorecard", ceiling: "L3", when: "daily, 5:00 AM, with F1", accept: "Every number ties to the records" },
    F5: { name: "Data health", ceiling: "L3", when: "daily, before F1", accept: "Every issue found is flagged before it reaches a forecast" },
    F6: { name: "Unusual-day register", ceiling: "L3", when: "on event", accept: "Every excluded day has a reason" },
  },
  "buyer": {
    B1: { name: "Deliveries not received", ceiling: "L3", when: "daily 10 AM", accept: "Every order due is received or explained within 7 days; the backlog falls each week" },
    B2: { name: "Price watch", ceiling: "L3", when: "Mondays 9 AM", accept: "Every slip is fixed before the bill is paid; every second rise gets a quote" },
    B3: { name: "Short deliveries", ceiling: "L3", when: "daily 7 PM", accept: "A credit note or the rest is asked for each" },
    B4: { name: "Supplier scorecard", ceiling: "L3", when: "the 1st, 9 AM", accept: "Ties to the orders and receivings" },
    B5: { name: "One supplier only", ceiling: "L3", when: "the 1st, 9 AM", accept: "Every big item has a second supplier listed within a quarter" },
    B6: { name: "Ask the supplier", ceiling: "L1", when: "daily 10 AM", accept: "Every message sent was approved by a person and named the right orders and group" },
    B7: { name: "Suggest orders", ceiling: "L1", when: "daily 8 AM", accept: "No order goes to a supplier unapproved; most suggestions are approved with few changes" },
    B8: { name: "Read the supplier groups", ceiling: "L1", when: "every 30 minutes, 8 AM to 9 PM", accept: "Every claim points at a real message; every reply sent was approved by a person" },
  },
  "stock-controller": {
    S1: { name: "Count check", ceiling: "L2", when: "9 AM, 1 PM, 5 PM, 9 PM, for counts of the last 3 days", accept: "The reason is accepted by the reviewing manager for most gaps; a red card when RM 500 or more is short" },
    S2: { name: "Count discipline", ceiling: "L3", when: "daily 10 AM", accept: "Every outlet has a full count each month, reviewed by a manager, with a second person" },
    S3: { name: "Losses review", ceiling: "L3", when: "Mondays 8 AM", accept: "Each top item gets an action" },
    S4: { name: "Transfers not received", ceiling: "L3", when: "daily 10 AM", accept: "Every transfer received within 2 days" },
    S5: { name: "Use first", ceiling: "L3", when: "daily 8 AM", accept: "Nothing binned past its date that was listed in time" },
  },
  "payables": {
    P1: { name: "Paid twice", ceiling: "L2", when: "daily 8 AM", accept: "Each case answered within a week; money asked back where it was paid twice" },
    P2: { name: "Paid over a warning", ceiling: "L2", when: "daily 8 AM", accept: "Fewer bills paid over a warning each month" },
    P3: { name: "Bills still open", ceiling: "L3", when: "Mondays 9 AM", accept: "Open bills over 60 days fall each week" },
    P4: { name: "Payments with no bill", ceiling: "L3", when: "Mondays 9 AM", accept: "Every ingredient payment has its bill within a week" },
  },
  "roster": {
    R1: { name: "Next week's roster", ceiling: "L3", when: "Thursdays and Saturdays 10 AM", accept: "Every roster published by Friday" },
    R2: { name: "Yesterday's attendance", ceiling: "L3", when: "daily 9 AM", accept: "No-shows and late clock-ins fall month on month" },
    R3: { name: "Before pay", ceiling: "L2", when: "Mondays 10 AM", accept: "Nothing undecided at payroll" },
    R4: { name: "Labour against sales", ceiling: "L3", when: "Mondays 9 AM", accept: "Each flag explained or acted on" },
  },
  "talent": {
    T1: { name: "Onboarding", ceiling: "L3", when: "Mondays 9 AM", accept: "Every joiner fully onboarded within 30 days" },
    T2: { name: "Probation", ceiling: "L2", when: "Mondays 9 AM", accept: "Every probation confirmed or extended in writing before it ends" },
    T3: { name: "Leavers with no last day", ceiling: "L3", when: "Mondays 9 AM", accept: "Every leaver has a last day" },
    T4: { name: "Certificates", ceiling: "L3", when: "Mondays 9 AM", accept: "None expired at a health inspection" },
  },
  "reputation": {
    RP1: { name: "Bad reviews with no reply", ceiling: "L2", when: "daily 10 AM", accept: "Every bad review answered within 2 days" },
    RP2: { name: "The week on Google", ceiling: "L3", when: "Mondays 9 AM", accept: "Each count drop and rating fall looked into" },
  },
  "growth": {
    M1: { name: "Today's texts", ceiling: "L3", when: "daily 11 AM", accept: "A refusing provider is named the same day it starts" },
    M2: { name: "What the texts brought back", ceiling: "L3", when: "Mondays 9 AM", accept: "Every loop shows its lift against its holdout and its cost; a loop with no lift is named" },
    M3: { name: "Google Maps rank", ceiling: "L3", when: "the 1st, 9 AM", accept: "Rank held or better at each outlet" },
    M4: { name: "Yesterday's ads", ceiling: "L3", when: "daily 9 AM", accept: "A campaign that stops showing is named the next morning; every budget change is seen by a person" },
    M5: { name: "The week on Google Ads", ceiling: "L3", when: "Mondays 9 AM", accept: "Cost per conversion by campaign; every Google bill marked paid within its month" },
  },
  "cart-closer": {
    CC1: { name: "Learn from each chat", ceiling: "L2", start: "L2", when: "within 10 minutes of a chat closing, going quiet for 6 hours or getting a reply from the team", accept: "No lesson carries a price, a discount, a promise or a customer's own words; few lessons undone by the owner" },
    CC2: { name: "Closing rate", ceiling: "L3", when: "Mondays 9 AM", accept: "Every number ties to the chats and bookings; test chats never counted" },
  },
  "analyst": {
    A1: { name: "Morning brief", ceiling: "L3", when: "daily 6 AM", accept: "Every number matches Office's sales page; no outlet missing" },
  },
  "kitchen-planner": {
    K1: { name: "Prep list", ceiling: "L3", when: "daily 7 AM", accept: "Fewer prep items run out or binned; the lead changes few lines" },
  },
  "floor-planner": {
    FP1: { name: "Serving times", ceiling: "L3", when: "Mondays 9 AM", accept: "Share within 10 minutes rises month on month" },
  },
};

/** A job as its agent's kit describes it, if the kit names it. */
export const kitJob = (agent: string, job: string): KitJob | undefined => KIT_JOBS[agent]?.[job];
