// The Reputation agent's checks at Celsius (docs/agents/reputation/birth-kit.md).
// Pure: rows in, cards out. Reads are ./load.ts; the schedule is ./jobs.ts.
//
// Office already replies to 4-5 star reviews on its own and drafts replies to
// bad ones. The drafts are never posted (24 since September, 0 posted), the
// review count drops overnight with nobody asking why. The local search rank
// moved to the Marketing agent (M3) on 23 Dec 2026.
import type { Proposal } from "../core/proposal";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;
const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const endOfDayMyt = (ymd: string) => new Date(`${ymd}T23:59:59+08:00`).toISOString();

// ─── RP1 bad reviews with no reply ─────────────────────────────────────────

export type BadReview = { id: string; outlet: string; reviewer: string | null; rating: number; comment: string | null; drafted: string };

export const BAD_KEY = (day: string) => `reputation:bad:${day}`;

export function badReviewsProposal(today: string, reviews: BadReview[], slow: Map<string, string[]> = new Map()): Proposal | null {
  if (!reviews.length) return null;
  const sorted = [...reviews].sort((a, b) => a.rating - b.rating || a.drafted.localeCompare(b.drafted));
  const slowHere = [...new Set(sorted.map((r) => r.outlet))].filter((o) => slow.get(o)?.length);
  const old = reviews.filter((r) => daysBetween(r.drafted, today) > 2).length;
  return {
    key: BAD_KEY(today), agent: "reputation", job: "RP1", outletId: null, level: "L1",
    title: "Bad reviews with no reply", label: "Reviews",
    summary: `${plural(reviews.length, "bad review")} (1 to 3 stars) with a reply drafted and not posted${old ? `, ${old} older than 2 days` : ""}`,
    attention: old ? "warn" : "info",
    facts: [
      ...(slowHere.length ? [`Floor planner: half or more of these orders took over 10 min last week: ${slowHere.map((o) => `${o} (${slow.get(o)!.join(", ")})`).join("; ")}`] : []),
      ...sorted.map((r) => `${r.outlet}, ${r.rating}★${r.reviewer ? ` from ${r.reviewer}` : ""}, ${dayWords(r.drafted)}: "${(r.comment ?? "no text").slice(0, 80)}"`),
    ],
    factsShown: 7, decider: "the outlet manager",
    actions: [{ key: "handled", label: "Replied", primary: true }],
    expiresAt: endOfDayMyt(today), payload: { reviews: sorted.map((r) => r.id) },
  };
}

// ─── RP2 the week on Google ────────────────────────────────────────────────

/** A day the review count falls by this many or more: reviews were removed (by Google or the reviewers). */
export const DROP_MIN = 5;

export type Snapshot = { day: string; count: number; rating: number | null; responded: number; fetched: number };
export type OutletWeek = { outlet: string; snaps: Snapshot[]; complaints: string[] };

export const WEEK_KEY = (week: string) => `reputation:week:${week}`;

export function weekProposal(week: string, weekLabel: string, outlets: OutletWeek[]): Proposal | null {
  const rows = outlets.filter((o) => o.snaps.length >= 2);
  if (!rows.length) return null;
  const facts: string[] = [];
  let drops = 0;
  for (const o of rows) {
    const s = [...o.snaps].sort((a, b) => a.day.localeCompare(b.day));
    const first = s[0], last = s.at(-1)!;
    const gained = s.slice(1).reduce((a, x, i) => a + Math.max(0, x.count - s[i].count), 0);
    const fell = s.slice(1).map((x, i) => ({ day: x.day, by: s[i].count - x.count })).filter((d) => d.by >= DROP_MIN);
    drops += fell.length;
    const rate = last.fetched ? Math.round((last.responded / last.fetched) * 100) : null;
    facts.push(`${o.outlet}: ${last.rating ?? "?"}★ (${first.rating ?? "?"} a week before), ${plural(gained, "new review")}, ${last.count.toLocaleString("en-MY")} in all${rate != null ? `, ${rate}% of recent reviews answered` : ""}`);
    for (const f of fell) facts.push(`${o.outlet}: the review count fell by ${f.by} on ${dayWords(f.day)}. Google removed them or reviewers did; check the profile`);
    if (o.complaints.length) facts.push(`${o.outlet}, raised in good reviews: ${o.complaints.slice(0, 4).join("; ")}`);
  }
  const fellRating = rows.filter((o) => {
    const s = [...o.snaps].sort((a, b) => a.day.localeCompare(b.day));
    return s[0].rating != null && s.at(-1)!.rating != null && s.at(-1)!.rating! < s[0].rating!;
  });
  return {
    key: WEEK_KEY(week), agent: "reputation", job: "RP2", outletId: null, level: "L1",
    title: `Google reviews, ${weekLabel}`, label: "Reviews",
    summary: [fellRating.length ? `Rating down at ${fellRating.map((o) => o.outlet).join(", ")}` : "Ratings held", drops ? `${plural(drops, "day")} the review count fell` : ""].filter(Boolean).join("; "),
    attention: fellRating.length || drops ? "warn" : "info",
    facts, factsShown: 6, decider: "the owner",
    actions: [{ key: "handled", label: "Seen", primary: true }],
    expiresAt: null, payload: { week, drops, ratingDown: fellRating.map((o) => o.outlet) },
  };
}
