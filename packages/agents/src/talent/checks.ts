// The Talent agent's checks at Celsius (docs/agents/talent/birth-kit.md).
// Pure: rows in, cards out. Reads are ./load.ts; the schedule is ./jobs.ts.
//
// Office has the pieces (onboarding steps, probation reviews, certificates,
// leaver deactivation) but nobody uses most of them: 0 of 15 joiners since
// September has an onboarding step done, no probation review was ever
// written, and leavers are switched off with no last day recorded.
import type { Proposal } from "../core/proposal";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;
const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const endOfDayMyt = (ymd: string) => new Date(`${ymd}T23:59:59+08:00`).toISOString();

// ─── T1 onboarding ─────────────────────────────────────────────────────────

/** Joiners in the last this-many days are followed until onboarding is done. */
export const ONBOARD_DAYS = 60;

export type Joiner = { userId: string; name: string; joined: string; steps: number; done: number };

export const ONBOARD_KEY = (week: string) => `talent:onboarding:${week}`;

export function onboardingProposal(week: string, today: string, joiners: Joiner[]): Proposal | null {
  const behind = joiners.filter((j) => j.steps > 0 && j.done < j.steps && daysBetween(j.joined, today) <= ONBOARD_DAYS)
    .sort((a, b) => a.joined.localeCompare(b.joined));
  if (!behind.length) return null;
  const none = behind.filter((j) => j.done === 0).length;
  return {
    key: ONBOARD_KEY(week), agent: "talent", job: "T1", outletId: null, level: "L1",
    title: "New staff onboarding", label: "Onboarding",
    summary: `${plural(behind.length, "new joiner")} with onboarding not finished${none ? `, ${none} with nothing done` : ""}`,
    attention: behind.some((j) => daysBetween(j.joined, today) > 14) ? "warn" : "info",
    facts: behind.map((j) => `${j.name}, joined ${dayWords(j.joined)} (${daysBetween(j.joined, today)} days): ${j.done} of ${j.steps} steps done`),
    factsShown: 8, decider: "the outlet manager", actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: endOfDayMyt(today), payload: { behind: behind.map((j) => j.userId) },
  };
}

// ─── T2 probation ──────────────────────────────────────────────────────────

/** A review is asked for this many days before probation ends. */
export const PROBATION_AHEAD_DAYS = 21;

export type OnProbation = { userId: string; name: string; joined: string; ends: string | null; reviewed: boolean };

export const PROBATION_KEY = (week: string) => `talent:probation:${week}`;

/** Full-timers: probation ending soon or ended with no review; full-timers joined in the last year with no end date. Pure. */
export function probationProposal(week: string, today: string, people: OnProbation[]): Proposal | null {
  const due = people.filter((p) => p.ends && !p.reviewed && daysBetween(today, p.ends) <= PROBATION_AHEAD_DAYS && daysBetween(p.ends, today) <= 90)
    .sort((a, b) => a.ends!.localeCompare(b.ends!));
  const noDate = people.filter((p) => !p.ends && daysBetween(p.joined, today) <= 365);
  if (!due.length && !noDate.length) return null;
  return {
    key: PROBATION_KEY(week), agent: "talent", job: "T2", outletId: null, level: "L1",
    title: "Probation", label: "Probation",
    summary: [due.length ? `${plural(due.length, "probation review")} due` : "", noDate.length ? `${plural(noDate.length, "full-timer")} with no probation end date` : ""].filter(Boolean).join("; "),
    attention: due.some((p) => p.ends! < today) ? "warn" : "info",
    facts: [
      ...due.map((p) => p.ends! < today
        ? `${p.name}: probation ended ${dayWords(p.ends!)} with no review. Confirm, extend or end it in writing`
        : `${p.name}: probation ends ${dayWords(p.ends!)}. Write the review before then`),
      ...(noDate.length ? [`No probation end date: ${noDate.map((p) => `${p.name} (joined ${dayWords(p.joined)})`).join(", ")}`] : []),
    ],
    factsShown: 8, decider: "the outlet manager", actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: endOfDayMyt(today), payload: { due: due.map((p) => p.userId), noDate: noDate.map((p) => p.userId) },
  };
}

// ─── T3 leavers' records ───────────────────────────────────────────────────

export type Leaver = { userId: string; name: string; deactivatedOn: string | null };

export const LEAVERS_KEY = (week: string) => `talent:leavers:${week}`;

export function leaversProposal(week: string, today: string, leavers: Leaver[]): Proposal | null {
  if (!leavers.length) return null;
  return {
    key: LEAVERS_KEY(week), agent: "talent", job: "T3", outletId: null, level: "L1",
    title: "Leavers with no last day", label: "Leavers",
    summary: `${plural(leavers.length, "person")} switched off with no last day recorded`,
    attention: "info",
    facts: [
      ...leavers.map((l) => `${l.name}${l.deactivatedOn ? `, switched off ${dayWords(l.deactivatedOn)}` : ""}: record the last day so final pay, leave and EPF close right`),
    ],
    factsShown: 8, decider: "HR", actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: endOfDayMyt(today), payload: { leavers: leavers.map((l) => l.userId) },
  };
}

// ─── T4 certificates ───────────────────────────────────────────────────────

export const CERT_AHEAD_DAYS = 30;

export type Cert = { id: string; name: string; person: string; expires: string };

export const CERTS_KEY = (week: string) => `talent:certs:${week}`;

export function certsProposal(week: string, today: string, certs: Cert[]): Proposal | null {
  const shown = certs.filter((c) => daysBetween(today, c.expires) <= CERT_AHEAD_DAYS).sort((a, b) => a.expires.localeCompare(b.expires));
  if (!shown.length) return null;
  const expired = shown.filter((c) => c.expires < today);
  return {
    key: CERTS_KEY(week), agent: "talent", job: "T4", outletId: null, level: "L1",
    title: "Certificates", label: "Certificates",
    summary: [expired.length ? `${plural(expired.length, "certificate")} expired` : "", shown.length - expired.length ? `${shown.length - expired.length} expiring within ${CERT_AHEAD_DAYS} days` : ""].filter(Boolean).join("; "),
    attention: expired.length ? "warn" : "info",
    facts: shown.map((c) => `${c.person}: ${c.name} ${c.expires < today ? "expired" : "expires"} ${dayWords(c.expires)}`),
    factsShown: 8, decider: "the outlet manager", actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: endOfDayMyt(today), payload: { certs: shown.map((c) => c.id) },
  };
}
