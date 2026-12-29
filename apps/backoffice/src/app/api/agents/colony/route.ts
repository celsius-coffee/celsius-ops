import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { agentNames, agentsLeader, bornLevels } from "@celsius/agents";

export const dynamic = "force-dynamic";

// GET /api/agents/colony — the agents as a company, for /agents (Gosamē's
// Colony, written for Celsius on 30 Dec 2026, Ammar: "add the agents colony in
// celsius aswell"): the Agents Leader's scoreboard over 14 days with each
// job's next level as a checklist and what its review would say now, every
// level change, the reviews every other Monday, the lessons kept and what each
// agent cost in 30 days. Every number comes from the agents' own records
// (agent_run, agent_decision, agent_proposal, AppConfig). Owners and admins
// only; reads only.

export type ColonyJob = agentsLeader.JobScore & { next: { to: string | null; steps: agentsLeader.NextStep[] }; verdict: agentsLeader.Verdict };
export type ColonyView = {
  since: string;
  board: { autonomyPct: number; atCeiling: number; items: number; touches: number; material: number; runs: number; failed: number };
  jobs: ColonyJob[];
  changes: { agent: string; agentName: string; job: string; name: string; level: string; since: string; why: string }[];
  reviews: { agent: string; agentName: string; ymd: string; status: string; summary: string }[];
  lessons: number;
  cost30: { agent: string; agentName: string; rm: number; runs: number }[];
  nextReview: string;
  lastReview: string | null;
};

type ReviewRow = { key: string; agent: string; status: string; body: { summary?: string } | null };
type CostRow = { agent: string; rm: number; runs: number };

/** The next review day (every other Monday, just after midnight), YYYY-MM-DD in Malaysia. */
function nextReviewDay(now: Date): string {
  for (let h = 0; h < 16 * 24; h++) {
    const t = new Date(now.getTime() + h * 3_600_000);
    if (agentsLeader.reviewDue(t)) return new Date(t.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  }
  return "";
}

export async function GET() {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "OWNER" && user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const now = new Date();
    const since30 = new Date(now.getTime() - 30 * 86_400_000);
    const names = agentNames();
    const [board, levels, lessons, reviews, cost] = await Promise.all([
      agentsLeader.currentScoreboard({ db: prisma, born: bornLevels(), names }, now),
      agentsLeader.readLevels(prisma).catch(() => ({} as agentsLeader.JobLevels)),
      agentsLeader.readLessons(prisma).catch(() => ({})),
      prisma.$queryRaw<ReviewRow[]>`
        select key, agent, status, body from agent_proposal where key like 'alreview:%' order by key desc limit 40`.catch(() => [] as ReviewRow[]),
      prisma.$queryRaw<CostRow[]>`
        select agent, coalesce(sum(cost_rm), 0)::float as rm, count(*)::int as runs
        from agent_run where started_at >= ${since30} group by agent`.catch(() => [] as CostRow[]),
    ]);
    const jobs: ColonyJob[] = board.jobs.map((j) => ({ ...j, next: agentsLeader.nextSteps(j), verdict: agentsLeader.verdictFor(j) }));
    const nameOf = (agent: string, job: string) => agentsLeader.specOf(agent, job)?.name ?? agentsLeader.kitJob(agent, job)?.name ?? job;
    const changes = Object.entries(levels)
      .map(([key, v]) => { const [agent, job] = key.split("/"); return { agent, agentName: names[agent] ?? agent, job, name: nameOf(agent, job), level: v.level, since: v.since, why: v.why }; })
      .sort((a, b) => b.since.localeCompare(a.since));
    const reviewList = reviews.map((r) => ({ agent: r.agent, agentName: names[r.agent] ?? r.agent, ymd: r.key.split(":").at(-1) ?? "", status: r.status, summary: r.body?.summary ?? "" }));
    const view: ColonyView = {
      since: board.since,
      board: {
        autonomyPct: board.autonomyPct, atCeiling: board.atCeiling, items: board.items,
        touches: jobs.reduce((s, j) => s + j.touches, 0), material: jobs.reduce((s, j) => s + j.material, 0),
        runs: jobs.reduce((s, j) => s + j.runs, 0), failed: jobs.reduce((s, j) => s + j.failed, 0),
      },
      jobs, changes, reviews: reviewList,
      lessons: Object.keys(lessons).length,
      cost30: cost.map((c) => ({ agent: c.agent, agentName: names[c.agent] ?? c.agent, rm: Math.round(c.rm * 100) / 100, runs: c.runs })).sort((a, b) => b.rm - a.rm || b.runs - a.runs),
      nextReview: nextReviewDay(now),
      lastReview: reviewList[0]?.ymd ?? null,
    };
    return NextResponse.json(view);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
