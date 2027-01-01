// Every job the agents run on the runtime, in one list for the runner
// (backoffice /api/cron/agents). A role's jobs join this list as the role is
// born from its birth kit (docs/agents/job-catalog.md). The Agents Leader
// came first (phase 2, 18 Dec 2026): scoreboard, promotions, lessons. The
// Forecaster followed the same day (F1, 5:00 AM), then the Buyer and the
// Stock controller (23 Dec 2026), then every other role and Marketing the same day.
import type { PrismaClient } from "@prisma/client";
import type { JobDef } from "./core/run";
import type { AgentLevel } from "./core/proposal";
import { AL2_JOB, AL4_JOB, AL5_JOB } from "./agents-leader/jobs-al";
import { F1_JOB } from "./forecaster/jobs";
import type { ForecastSales } from "./forecaster/load";
import { BUYER_JOBS, type SuggestOrders } from "./buyer/jobs";
import { STOCK_JOBS } from "./stock-controller/jobs";
import { PAYABLES_JOBS } from "./payables/jobs";
import { ROSTER_JOBS } from "./roster/jobs";
import { TALENT_JOBS } from "./talent/jobs";
import { REPUTATION_JOBS } from "./reputation/jobs";
import { ANALYST_JOBS } from "./analyst/jobs";
import { KITCHEN_JOBS } from "./kitchen-planner/jobs";
import { FLOOR_JOBS } from "./floor-planner/jobs";
import { MARKETING_JOBS } from "./marketing/jobs";
import { CART_JOBS, type CartCoach } from "./cart-closer/jobs";
import type { StockReads } from "./stock-controller/load";

/**
 * born: from the role list (./roles.ts) when the caller leaves it out.
 * sales: the outlets' sales, which only Office can join (unified sales); the Forecaster reads them.
 * stock: prices and recipe use, which Office works out (P&L costing, consumption engine); the Stock controller reads them.
 * cartCoach: the model that reads a cart chat for lessons; without it the Cart closer does not learn.
 */
export type AgentsCtx = { db: PrismaClient; born?: Record<string, AgentLevel>; names?: Record<string, string>; sales?: ForecastSales; stock?: StockReads; cartCoach?: CartCoach; suggestOrders?: SuggestOrders };

export const JOBS: JobDef<AgentsCtx>[] = [AL2_JOB, AL4_JOB, AL5_JOB, F1_JOB, ...BUYER_JOBS, ...STOCK_JOBS, ...PAYABLES_JOBS, ...ROSTER_JOBS, ...TALENT_JOBS, ...REPUTATION_JOBS, ...ANALYST_JOBS, ...KITCHEN_JOBS, ...FLOOR_JOBS, ...MARKETING_JOBS, ...CART_JOBS];

/**
 * The jobs due now (Malaysian time). The runner wakes every 10 minutes: an
 * hourly job runs on the hour's first wake only (minutes 0-9), a job with
 * `everyMinutes` on every wake that falls on its step. A job whose check
 * fails is left out and reported.
 */
export async function dueJobs(ctx: AgentsCtx, now = new Date(), jobs: JobDef<AgentsCtx>[] = JOBS): Promise<JobDef<AgentsCtx>[]> {
  const minute = now.getUTCMinutes();
  const due = await Promise.all(jobs.map(async (j) => {
    if (j.everyMinutes ? Math.floor(minute / 10) % Math.max(1, Math.round(j.everyMinutes / 10)) !== 0 : minute >= 10) return false;
    try { return await j.due(now, ctx); } catch (e) { console.error(`[agents] ${j.agent} ${j.id} due check failed:`, (e as Error)?.message ?? e); return false; }
  }));
  return jobs.filter((_, i) => due[i]);
}
