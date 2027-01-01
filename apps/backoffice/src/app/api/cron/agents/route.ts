import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { prisma } from "@/lib/prisma";
import { JOBS, agentNames, bornLevels, dueJobs, expireProposals, runJob } from "@celsius/agents";
import { forecastSales } from "@/lib/agents/forecast-sales";
import { stockReads } from "@/lib/agents/stock-reads";
import { suggestOrders } from "@/lib/inventory/buyer-suggestions";
import { cartCoach } from "@/lib/agents/cart-coach";
import { readThread } from "@/lib/agents/supplier-reader";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// GET /api/cron/agents — the agents' runner, every 10 minutes (vercel.json),
// ported from Gosamē's apps/runner (docs/agents/agents-charter.md). It runs
// every job in @celsius/agents that is due, Malaysian time: hourly jobs on the
// hour's first wake, jobs with everyMinutes on each. The runtime logs each run
// (agent_run) and stores its proposals (agent_proposal); this route only wakes
// it. It then closes cards nobody answered (expireProposals).
//
// The runtime's tables are migration 20261218_agent_runtime. The Forecaster
// reads sales through ctx.sales, which only Office can join (unified sales);
// the Stock controller reads prices and recipe use through ctx.stock.
// With the cron secret, one job can be run by hand: ?job=<role>/<job id>.
export async function GET(req: NextRequest) {
  const cron = checkCronAuth(req.headers);
  if (!cron.ok) return NextResponse.json({ error: cron.error }, { status: cron.status });
  const pick = req.nextUrl.searchParams.get("job");
  const ctx = { db: prisma, born: bornLevels(), names: agentNames(), sales: forecastSales(), stock: stockReads(), cartCoach: cartCoach(), suggestOrders, readThread: readThread() };
  const jobs = pick ? JOBS.filter((j) => `${j.agent}/${j.id}` === pick) : await dueJobs(ctx);
  if (pick && !jobs.length) return NextResponse.json({ error: `No job ${pick}` }, { status: 404 });
  const runs = [];
  for (const job of jobs) runs.push(await runJob(job, ctx));
  const expired = await expireProposals(prisma);
  return NextResponse.json({ ran: runs.length, runs, expired });
}
