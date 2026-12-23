// The Talent agent's jobs on the runtime (docs/agents/talent/birth-kit.md § 2),
// all Mondays 9 AM Malaysia time:
//   T1  new joiners whose onboarding isn't finished
//   T2  probation reviews due, full-timers with no probation end date
//   T3  leavers switched off with no last day
//   T4  certificates expired or expiring in 30 days
// It reads only: it never confirms, ends or changes anyone's employment.
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "../core/run";
import { mytDay, mytHour, weekKey } from "../core/time";
import { CERT_AHEAD_DAYS, ONBOARD_DAYS, certsProposal, leaversProposal, onboardingProposal, probationProposal } from "./checks";
import { loadCerts, loadJoiners, loadLeaversWithoutEnd, loadProbation } from "./load";

type Ctx = { db: PrismaClient };
const mondayAt9 = (now: Date) => mytHour(now) === 9 && new Date(now.getTime() + 8 * 3_600_000).getUTCDay() === 1;

export const T1_JOB: JobDef<Ctx> = {
  agent: "talent", id: "T1", due: mondayAt9,
  run: async ({ db }, now) => {
    const joiners = await loadJoiners(db, ONBOARD_DAYS);
    const p = onboardingProposal(weekKey(now), mytDay(now), joiners);
    return { proposals: p ? [p] : [], items: joiners.length, note: p ? p.summary : "Every new joiner's onboarding is done" };
  },
};

export const T2_JOB: JobDef<Ctx> = {
  agent: "talent", id: "T2", due: mondayAt9,
  run: async ({ db }, now) => {
    const people = await loadProbation(db);
    const p = probationProposal(weekKey(now), mytDay(now), people);
    return { proposals: p ? [p] : [], items: people.length, note: p ? p.summary : "No probation review due" };
  },
};

export const T3_JOB: JobDef<Ctx> = {
  agent: "talent", id: "T3", due: mondayAt9,
  run: async ({ db }, now) => {
    const leavers = await loadLeaversWithoutEnd(db, now);
    const p = leaversProposal(weekKey(now), mytDay(now), leavers);
    return { proposals: p ? [p] : [], items: leavers.length, note: p ? p.summary : "Every leaver has a last day" };
  },
};

export const T4_JOB: JobDef<Ctx> = {
  agent: "talent", id: "T4", due: mondayAt9,
  run: async ({ db }, now) => {
    const certs = await loadCerts(db, CERT_AHEAD_DAYS);
    const p = certsProposal(weekKey(now), mytDay(now), certs);
    return { proposals: p ? [p] : [], items: certs.length, note: p ? p.summary : "No certificate expiring" };
  },
};

export const TALENT_JOBS = [T1_JOB, T2_JOB, T3_JOB, T4_JOB];
