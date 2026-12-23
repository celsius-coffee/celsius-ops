// The Marketing agent's checks at Celsius (docs/agents/marketing/birth-kit.md).
// Role key "growth" (roles.ts). Pure: rows in, cards out. Reads are ./load.ts;
// the schedule is ./jobs.ts.
//
// Why it exists (scan of 23 Dec 2026): the SMS provider rejected every
// marketing text for 18 days (4-22 Dec) and nobody was told; only win-back
// shows a clear lift for its cost; Google Ads stopped for 23 days in October
// with nobody asking why, and its autopilot changes budgets with nobody told;
// the Maps rank is scanned weekly and read by nobody.
import type { Proposal } from "../core/proposal";

const AGENT = "growth";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const rm = (n: number) => `RM ${n.toLocaleString("en-MY", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;

// ─── M1 today's texts ──────────────────────────────────────────────────────

export type LoopDay = { loop: string; sent: number; failed: number; waiting: number; capped: number; firstError: string | null };

/** A failure share this high means the provider is refusing the texts (4-22 Dec: 100%). */
export const FAIL_SHARE = 0.2;

/** Today's loop texts: a card only when the provider refused 20% or more, or texts are stuck unsent. */
export function smsDayProposal(day: string, provider: string | null, loops: LoopDay[], paused: string[]): Proposal | null {
  const sent = loops.reduce((s, l) => s + l.sent, 0), failed = loops.reduce((s, l) => s + l.failed, 0);
  const waiting = loops.reduce((s, l) => s + l.waiting, 0);
  const tried = sent + failed;
  const refused = tried >= 20 && failed / tried >= FAIL_SHARE;
  if (!refused && waiting === 0) return null;
  const err = loops.find((l) => l.firstError)?.firstError ?? null;
  return {
    key: `marketing:sms:${day}`, agent: AGENT, job: "M1", outletId: null, level: "L1",
    title: refused ? `${pct(failed / tried)} of today's texts were refused` : `${plural(waiting, "text")} not sent yet`,
    label: "Texts",
    summary: refused
      ? `${plural(failed, "text")} of ${tried} failed through ${provider ?? "the SMS provider"}${err ? ` ("${err.slice(0, 80)}")` : ""}. Check the provider before tomorrow's 9 AM run`
      : `${plural(waiting, "text")} from today's rounds are still waiting to go out`,
    attention: refused ? "danger" : "warn",
    facts: [
      ...loops.filter((l) => l.sent + l.failed + l.waiting > 0).map((l) =>
        `${l.loop}: ${l.sent} sent, ${l.failed} failed${l.waiting ? `, ${l.waiting} waiting` : ""}${l.capped ? `, ${l.capped} held by the weekly cap` : ""}`),
      ...(paused.length ? [`Paused: ${paused.join(", ")}`] : []),
      "\"Sent\" means the provider accepted the text, not that it reached the phone",
    ],
    factsShown: 6,
    decider: "the marketing lead", actions: [{ key: "handled", label: "Checked", primary: true }],
    expiresAt: null, payload: { day, provider, sent, failed, waiting },
  };
}

// ─── M2 what the texts brought back ────────────────────────────────────────

export type LoopResult = { loop: string; rounds: number; texted: number; textedBack: number; holdout: number; holdoutBack: number; revenue: number };

/** RM per text: a single-part SMS at the provider's rate; longer texts cost more, so this is the least it cost. */
export const RM_PER_TEXT = 0.1;
/** Below this many in the holdout, a loop's lift is too uncertain to call. */
export const MIN_HOLDOUT = 100;

/** Last 4 weeks' measured rounds by loop: who came back when texted against the holdout, extra buyers per 100 and the cost of each. */
export function smsWeekProposal(week: string, weekLabel: string, loops: LoopResult[]): Proposal | null {
  const live = loops.filter((l) => l.texted > 0);
  if (!live.length) return null;
  const rows = live.map((l) => {
    const t = l.textedBack / l.texted, h = l.holdout ? l.holdoutBack / l.holdout : null;
    const lift = h == null ? null : t - h;
    const extra = lift == null ? null : lift * l.texted;
    const cost = l.texted * RM_PER_TEXT;
    return { ...l, t, h, lift, extra, cost, perBuyer: extra && extra > 0 ? cost / extra : null, sure: l.holdout >= MIN_HOLDOUT };
  });
  const losing = rows.filter((r) => r.sure && r.lift != null && r.lift <= 0);
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  return {
    key: `marketing:sms-week:${week}`, agent: AGENT, job: "M2", outletId: null, level: "L1",
    title: `What the texts brought back, 4 weeks to ${weekLabel}`, label: "Texts",
    summary: losing.length
      ? `${losing.map((r) => r.loop).join(", ")} brought back no more customers than not texting; about ${rm(losing.reduce((s, r) => s + r.cost, 0))} spent on them`
      : `${plural(rows.reduce((s, r) => s + r.texted, 0), "text")}, at least ${rm(cost)}`,
    attention: losing.length ? "warn" : "info",
    facts: rows.sort((a, b) => b.texted - a.texted).map((r) =>
      `${r.loop}: ${pct(r.t)} came back when texted${r.h == null ? " (no holdout)" : ` against ${pct(r.h)} not texted`}` +
      (r.lift == null ? "" : `, ${r.lift >= 0 ? "+" : ""}${Math.round(r.lift * 1000) / 10} per 100`) +
      `; ${r.texted} texts, at least ${rm(r.cost)}` + (r.perBuyer ? `, ${rm(r.perBuyer)} per extra customer` : "") +
      (r.sure ? "" : `; holdout of ${r.holdout} is too small to call`)),
    factsShown: 8,
    decider: "the marketing lead", actions: [{ key: "handled", label: "Seen", primary: true }],
    expiresAt: null, payload: { week, losing: losing.map((r) => r.loop), costRm: Math.round(cost) },
  };
}

// ─── M3 Google Maps rank (was Reputation's RP3) ────────────────────────────

export type RankScan = { outlet: string; keyword: string; avgRank: number | null; found: number; total: number };

/** Each outlet's average rank where found and share of the map it shows up in, last month's latest scans against the month before. Pure. */
export function rankProposal(month: string, monthLabel: string, now: RankScan[], before: RankScan[]): Proposal | null {
  const sumUp = (xs: RankScan[]) => {
    const by = new Map<string, { ranks: number[]; found: number; total: number }>();
    for (const x of xs) {
      const o = by.get(x.outlet) ?? { ranks: [], found: 0, total: 0 };
      if (x.avgRank != null) o.ranks.push(x.avgRank);
      o.found += x.found; o.total += x.total;
      by.set(x.outlet, o);
    }
    return new Map([...by].map(([k, v]) => [k, {
      rank: v.ranks.length ? Math.round((v.ranks.reduce((a, b) => a + b, 0) / v.ranks.length) * 10) / 10 : null,
      seen: v.total ? Math.round((v.found / v.total) * 100) : 0,
    }]));
  };
  const a = sumUp(now), b = sumUp(before);
  if (!a.size) return null;
  const worse = [...a].filter(([k, v]) => { const p = b.get(k); return p && (p.seen - v.seen >= 10 || (v.rank != null && p.rank != null && v.rank - p.rank >= 2)); });
  return {
    key: `marketing:rank:${month}`, agent: AGENT, job: "M3", outletId: null, level: "L1",
    title: `Google Maps rank, ${monthLabel}`, label: "Search rank",
    summary: worse.length ? `Rank slipped at ${worse.map(([k]) => k).join(", ")}` : "Rank held or improved",
    attention: worse.length ? "warn" : "info",
    facts: [...a].sort((x, y) => x[0].localeCompare(y[0])).map(([k, v]) => {
      const p = b.get(k);
      return `${k}: average rank ${v.rank ?? "not found"} where found, seen on ${v.seen}% of the map${p ? ` (month before ${p.rank ?? "not found"}, ${p.seen}%)` : ""}`;
    }),
    decider: "the owner", actions: [{ key: "handled", label: "Seen", primary: true }],
    expiresAt: null, payload: { month, worse: worse.map(([k]) => k) },
  };
}

// ─── M4 yesterday's ads ────────────────────────────────────────────────────

export type CampaignDay = { campaign: string; enabled: boolean; costRm: number; impressions: number; usualRm: number };
export type BudgetChange = { campaign: string; fromRm: number | null; toRm: number; by: string | null; status: string };

/** Spend this many times the usual, and at least RM 50 over, is called out. */
export const SPEND_JUMP = 1.5;
/** The ads sync is late when its last good run is older than this. */
export const SYNC_LATE_HOURS = 36;

/** Yesterday's ads: a card when a live campaign showed nowhere, spend jumped, the sync is late or a budget was changed. */
export function adsDayProposal(day: string, campaigns: CampaignDay[], changes: BudgetChange[], syncAgeHours: number | null): Proposal | null {
  const dark = campaigns.filter((c) => c.enabled && c.impressions === 0 && c.usualRm > 0);
  const jumps = campaigns.filter((c) => c.usualRm > 0 && c.costRm >= c.usualRm * SPEND_JUMP && c.costRm - c.usualRm >= 50);
  const late = syncAgeHours == null || syncAgeHours > SYNC_LATE_HOURS;
  const applied = changes.filter((c) => c.status === "applied");
  if (!dark.length && !jumps.length && !late && !applied.length) return null;
  const spent = campaigns.reduce((s, c) => s + c.costRm, 0);
  const parts = [
    dark.length ? `${plural(dark.length, "live campaign")} showed nowhere` : "",
    jumps.length ? `spend jumped on ${plural(jumps.length, "campaign")}` : "",
    late ? "the ads numbers are out of date" : "",
    applied.length ? `${plural(applied.length, "budget")} changed` : "",
  ].filter(Boolean);
  return {
    key: `marketing:ads:${day}`, agent: AGENT, job: "M4", outletId: null, level: "L1",
    title: `Google Ads, ${dayWords(day)}`, label: "Ads",
    summary: `${parts.join("; ").replace(/^./, (c) => c.toUpperCase())}. ${rm(spent)} spent`,
    attention: dark.length || late ? "danger" : "warn",
    facts: [
      ...dark.map((c) => `${c.campaign}: no impressions (usually ${rm(c.usualRm)} a day). Check billing and the campaign`),
      ...jumps.map((c) => `${c.campaign}: ${rm(c.costRm)} against a usual ${rm(c.usualRm)}`),
      ...(late ? [syncAgeHours == null ? "The ads sync has never run successfully" : `The ads sync last worked ${Math.round(syncAgeHours)} hours ago`] : []),
      ...applied.map((c) => `${c.campaign}: daily budget ${c.fromRm == null ? "" : `${rm(c.fromRm)} → `}${rm(c.toRm)}, by ${c.by ?? "the autopilot, with nobody asked"}`),
    ],
    factsShown: 8,
    decider: "the marketing lead", actions: [{ key: "handled", label: "Checked", primary: true }],
    expiresAt: null, payload: { day, dark: dark.map((c) => c.campaign), jumps: jumps.map((c) => c.campaign), late, changes: applied.length },
  };
}

// ─── M5 the week on Google Ads ─────────────────────────────────────────────

export type CampaignWeek = { campaign: string; costRm: number; clicks: number; conversions: number; prevCostRm: number; prevConversions: number };
export type AdsMonthBill = { month: string; totalRm: number; paid: boolean };

/** Last week by campaign against the week before, and Google bills from earlier months not marked paid. */
export function adsWeekProposal(week: string, weekLabel: string, campaigns: CampaignWeek[], bills: AdsMonthBill[]): Proposal | null {
  const live = campaigns.filter((c) => c.costRm > 0 || c.prevCostRm > 0);
  const unpaid = bills.filter((b) => !b.paid && b.totalRm > 0);
  if (!live.length && !unpaid.length) return null;
  const cpa = (cost: number, conv: number) => (conv > 0 ? cost / conv : null);
  const worse = live.filter((c) => {
    const a = cpa(c.costRm, c.conversions), b = cpa(c.prevCostRm, c.prevConversions);
    return c.costRm >= 100 && ((a == null && c.prevConversions > 0) || (a != null && b != null && a >= b * 1.3));
  });
  const spent = live.reduce((s, c) => s + c.costRm, 0), prev = live.reduce((s, c) => s + c.prevCostRm, 0);
  return {
    key: `marketing:ads-week:${week}`, agent: AGENT, job: "M5", outletId: null, level: "L1",
    title: `Google Ads, ${weekLabel}`, label: "Ads",
    summary: [
      `${rm(spent)} spent (${rm(prev)} the week before)`,
      worse.length ? `cost per conversion up 30% or more on ${worse.map((c) => c.campaign).join(", ")}` : "",
      unpaid.length ? `${plural(unpaid.length, "month")} of Google bills not marked paid` : "",
    ].filter(Boolean).join("; "),
    attention: unpaid.length || worse.length ? "warn" : "info",
    facts: [
      ...live.sort((a, b) => b.costRm - a.costRm).map((c) => {
        const a = cpa(c.costRm, c.conversions);
        return `${c.campaign}: ${rm(c.costRm)}, ${c.clicks} clicks, ${Math.round(c.conversions)} conversions${a ? `, ${rm(a)} each` : ""}`;
      }),
      ...unpaid.map((b) => `Bill for ${b.month}: ${rm(b.totalRm)}, not marked paid`),
    ],
    factsShown: 8,
    decider: "the marketing lead", actions: [{ key: "handled", label: "Seen", primary: true }],
    expiresAt: null, payload: { week, spentRm: Math.round(spent), worse: worse.map((c) => c.campaign), unpaid: unpaid.map((b) => b.month) },
  };
}

export { median };
