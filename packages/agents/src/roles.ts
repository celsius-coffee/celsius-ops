// The Celsius agent roles (docs/agents/job-catalog.md): the one list every
// surface reads. Ported from Gosamē's model on 18 Dec 2026 (Ammar: "we need
// agents like gosame here"). Role names follow Gosamē's catalog so both
// companies speak the same language.
//
// A role groups the automations that already run today (their rows in
// agent_registry, migration 080/081, keep their own off/shadow/armed switch).
// Grouping changes nothing about what an automation does. A role is "born"
// only once its birth kit is written and its first job runs on the runtime
// (./core/run.ts); until then it has no level, and its automations run as
// they always have.
//
// Pure data and types: safe to import from client pages.

import type { AgentLevel } from "./core/proposal";

export const ROLE_AREAS = [
  { key: "buying", label: "Buying and stock" },
  { key: "money", label: "Money" },
  { key: "people", label: "People" },
  { key: "customers", label: "Customers" },
  { key: "operations", label: "Operations" },
] as const;
export type RoleArea = (typeof ROLE_AREAS)[number]["key"];

export const ROLE_KEYS = [
  "agents-leader",
  "forecaster",
  "buyer",
  "stock-controller",
  "roster",
  "talent",
  "controller",
  "payables",
  "reputation",
  "growth",
  "cart-closer",
  "ops-coach",
  "analyst",
  "kitchen-planner",
  "floor-planner",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** Born under the charter: its birth kit, the day it was born and its level now. */
export type RoleBirth = { level: AgentLevel; on: string; kit: string };

export type RoleDef = {
  key: RoleKey;
  name: string;
  area: RoleArea;
  /** what it does, one line */
  does: string;
  /** how it is measured */
  measuredBy: string;
  /** the agent_registry keys of the automations it takes over (each key belongs to one role) */
  takesOver: readonly string[];
  /** the level its jobs start at when born; the ceiling still caps each job */
  startsAt: AgentLevel;
  /** what it may never do on its own */
  limits: readonly string[];
  birth?: RoleBirth;
};

const MONEY_LIMIT = "Money out stays at L1 (a person taps every payment) until the owner sets a payment limit.";
const PUBLISHED_LIMIT = "Anything published or sent to customers stays at L2 or below.";
const PEOPLE_LIMIT = "People decisions (hiring, warnings, pay, leaving) stay with a person.";

export const ROLES: readonly RoleDef[] = [
  {
    key: "agents-leader", name: "Agents Leader", area: "operations",
    does: "Manages the agents: writes birth kits, reviews every job every two weeks, promotes and demotes, turns corrections into lessons",
    measuredBy: "Autonomy %: the share of work done at L2 or L3, counted only where outcome quality holds",
    takesOver: [],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-18", kit: "docs/agents/agents-charter.md" },
    limits: [
      "Changes to the charter, the levels or the role list are proposed; the owner decides.",
      "It promotes other jobs on its own with Undo; its own jobs and the money roles' jobs it only recommends.",
    ],
  },
  {
    key: "forecaster", name: "Forecaster", area: "operations",
    does: "Forecasts each outlet's orders and net sales for the next 7 days, by hour, with a range, and scores yesterday every morning",
    measuredBy: "How far off on daily orders and net sales over 14 days, against the same day last week",
    takesOver: [],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-18", kit: "docs/agents/forecaster/birth-kit.md" },
    limits: [
      "Never orders, preps, rosters or prices anything: other agents decide with its numbers.",
      "Never changes a sales record; days it leaves out are marked, each with its reason.",
    ],
  },
  {
    key: "buyer", name: "Buyer", area: "buying",
    does: "Watches every supplier order: deliveries not received, price rises and typing slips, short deliveries, a monthly supplier scorecard, items with one supplier",
    measuredBy: "Lines a person changed or added; items that still ran out",
    takesOver: ["procurement_supplier_chat", "procurement_verifier", "procurement_pop_verifier"],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/buyer/birth-kit.md" },
    limits: [
      "Never receives goods or approves a payment: no one orders, receives and pays alone.",
      "A draft that fails a check is held for a person; the Buyer cannot override a check.",
      MONEY_LIMIT,
    ],
  },
  {
    key: "stock-controller", name: "Stock controller", area: "buying",
    does: "Keeps the stock numbers true: checks every count against the records, keeps counts on time and reviewed, reviews losses and transfers",
    measuredBy: "Count gaps in RM; gap reasons a person changed; food cost against target",
    takesOver: ["par_levels_recalc", "consumption_engine", "stock_count_auto_approve"],
    startsAt: "L2",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/stock-controller/birth-kit.md" },
    limits: [
      "Never changes stock itself: a count or a waste entry is always the record.",
      "Never names a person as the cause of a gap.",
    ],
  },
  {
    key: "roster", name: "Roster", area: "people",
    does: "Watches rosters and time: next week's roster out on time, no-shows and late clock-ins, hours and overtime decided before pay, labour against sales",
    measuredBy: "Rosters out before Friday; no-shows and late clock-ins; hours per RM 1,000 of sales",
    takesOver: ["hr_schedule_generator", "hr_attendance_auto_close", "labour_variance"],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/roster/birth-kit.md" },
    limits: ["A roster is published by a manager.", PEOPLE_LIMIT],
  },
  {
    key: "talent", name: "Talent", area: "people",
    does: "Looks after people's records from joining to leaving: onboarding done, probation reviewed, leavers' last days recorded, certificates renewed",
    measuredBy: "Joiners fully onboarded in 30 days; probation reviews on time; expired certificates",
    takesOver: ["hr_deactivate_resigned", "hr_ops_agent"],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/talent/birth-kit.md" },
    limits: [PEOPLE_LIMIT],
  },
  {
    key: "controller", name: "Controller", area: "money",
    does: "Keeps the books: daily POS journals, categorising bank lines, posting to the ledger, month-end close prep, data freshness",
    measuredBy: "Journals a person reversed; days to close; unexplained bank lines",
    takesOver: ["finance_gl_post", "finance_eod", "finance_warehouse"],
    startsAt: "L2",
    limits: ["Never moves money.", "The month-end close is confirmed by a person."],
  },
  {
    key: "payables", name: "Payables", area: "money",
    does: "Watches every supplier payment: bills paid twice, bills paid over a warning, bills still open, payments with no bill",
    measuredBy: "Ringgit paid twice and got back; warnings answered before paying; open bills older than 60 days",
    takesOver: ["finance_ap_agent", "finance_ap_match_apply"],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/payables/birth-kit.md" },
    limits: [MONEY_LIMIT],
  },
  {
    key: "reputation", name: "Reputation", area: "customers",
    does: "Gets bad reviews answered, reads the week on Google (rating, new reviews, reviews removed) and the monthly Maps rank",
    measuredBy: "Rating and review velocity; replies a person changed; time to reply",
    takesOver: ["reviews_auto_reply", "reviews_negative_drafts", "reviews_daily_snapshot"],
    startsAt: "L2",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/reputation/birth-kit.md" },
    limits: [PUBLISHED_LIMIT, "Replies to bad reviews are posted by a person."],
  },
  {
    key: "growth", name: "Marketing", area: "customers",
    does: "Watches the texts (did they go out, did they bring customers back, at what cost), the Google Maps rank and Google Ads (spend, outages, budget changes, bills)",
    measuredBy: "Extra customers brought back per ringgit: texts against their holdout, ads per conversion; Maps rank held or better",
    takesOver: [
      "sms_lifecycle_loops", "round_gap_loop", "campaigns_auto", "order_loyalty_pushes",
      "friday_marketing_loop", "loyalty_pool_tuner", "pos_poster_autopilot", "pos_pairing_tuner",
      "marketing_strategist",
    ],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/marketing/birth-kit.md" },
    limits: [PUBLISHED_LIMIT, "Ad spend above the set budget waits for a person.", "It never sends a text, pauses a loop or changes a budget itself; it tells a person."],
  },
  {
    key: "cart-closer", name: "Cart closer", area: "customers",
    does: "Closes coffee cart bookings on WhatsApp, and learns from each chat that ends in a payment, goes quiet or gets a reply from the team",
    measuredBy: "The share of cart enquiries that end in a payment",
    takesOver: [],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/cart-closer/birth-kit.md" },
    limits: [
      PUBLISHED_LIMIT,
      "Prices, discounts and terms are locked in code; no lesson can carry one.",
      "A new fact about the service waits for the owner. Every lesson can be undone.",
    ],
  },
  {
    key: "ops-coach", name: "Ops coach", area: "operations",
    does: "The area manager: nudges outlets on checklists, clock-ins, counts and reviews, pages on KPI misses, keeps the weekly scoreboard",
    measuredBy: "Checklists done on time; KPI misses caught the same day; nudges that changed nothing",
    takesOver: ["ops_nudges", "ops_pulse", "ops_scoreboard", "ops_intelligence"],
    startsAt: "L1",
    limits: [PEOPLE_LIMIT],
  },
  {
    key: "analyst", name: "Analyst", area: "operations",
    does: "Writes the 6 AM morning brief: yesterday's sales by outlet against a usual same weekday, and what every agent has waiting",
    measuredBy: "Numbers a person found wrong; questions answered without a follow-up",
    takesOver: ["celsius_overview"],
    startsAt: "L2",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/analyst/birth-kit.md" },
    limits: ["Every number comes from a record; a comparison names its baseline."],
  },
  {
    key: "kitchen-planner", name: "Kitchen planner", area: "operations",
    does: "Writes each outlet's prep list every morning: how much of each in-house item a usual day needs, in batches",
    measuredBy: "Prep items run out or binned; lists the kitchen lead changed",
    takesOver: [],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/kitchen-planner/birth-kit.md" },
    limits: ["Never changes a recipe or stock: the list is a guide the kitchen lead adjusts."],
  },
  {
    key: "floor-planner", name: "Floor planner", area: "operations",
    does: "Reads how long customers wait, by outlet and channel (counter, QR table, app pickup), lunch apart, and failed app orders",
    measuredBy: "Share of orders served within 10 minutes",
    takesOver: [],
    startsAt: "L1",
    birth: { level: "L1", on: "2026-12-23", kit: "docs/agents/floor-planner/birth-kit.md" },
    limits: [PEOPLE_LIMIT],
  },
];

export const roleByKey = (key: string): RoleDef | undefined => ROLES.find((r) => r.key === key);
export const isRoleKey = (key: string): key is RoleKey => (ROLE_KEYS as readonly string[]).includes(key);

/** The role that owns an automation (an agent_registry key), or undefined when none does yet. */
export const roleOfAutomation = (registryKey: string): RoleDef | undefined =>
  ROLES.find((r) => r.takesOver.includes(registryKey));

/** Born roles and their levels, for the runtime. */
export const bornLevels = (): Record<string, AgentLevel> =>
  Object.fromEntries(ROLES.filter((r) => r.birth).map((r) => [r.key, r.birth!.level]));

/** Role names by key, for cards that name an agent. */
export const agentNames = (): Record<string, string> => Object.fromEntries(ROLES.map((r) => [r.key, r.name]));
