// The agents colony (Gosamē's lib/colony/team.ts, for Celsius): the goal and
// its numbers, where each born agent stands on the Agents Leader's rubric,
// every job's level and every change to one, the reviews every two weeks, the
// training clock and what each agent costs. Every number comes from the
// agents' own records (agent_run, agent_decision, agent_proposal, AppConfig,
// agent_actions). Reads only. A read that fails throws: a colony with numbers
// missing would look like agents that did nothing.
import { prisma } from "@/lib/prisma";
import { JOBS, LINKS, ROLES, TRUST_DAYS, agentsLeader, loadTrust, pausedAgents, roleOfAutomation, type PauseEntry } from "@celsius/agents";
import { LEVEL_INDEX, ROLE_GROUPS, autonomyOf, nextReviewDay, resultOf, reviewStatus, trainingWeek } from "./colony-rules";

const DAY = 86_400_000;

export type ColonyJob = {
  job: string; name: string; level: string; ceiling: string;
  runs: number; failed: number; items: number; scored: number; material: number; touches: number; cleanRuns: number;
  /** clean runs the next level needs; null when the Agents Leader has no window for it yet */
  window: number | null;
  when: string; accept: string;
  /** the next level and its conditions, met or not */
  next: { to: string | null; steps: agentsLeader.NextStep[] };
};
export type ColonyAgent = {
  key: string; name: string; bornOn: string;
  jobs: ColonyJob[];
  /** jobs its birth kit names that do not run yet */
  planned: number;
  runs: number; items: number; touches: number; material: number;
  /** 0-100, provisional; null with no runs in the window */
  result: number | null;
  autonomy: number;
  /** its week of training, while any job is below L2 */
  week: number | null;
  /** logged model cost of the automations it took over, last 30 days */
  costUsd: number;
  paused: PauseEntry | null;
};
export type LevelChange = { agent: string; job: string; name: string; level: string; since: string; why: string };
export type ReviewCard = { agent: string; ymd: string; status: ReturnType<typeof reviewStatus>; waiting: boolean; summary: string; verdicts: agentsLeader.Verdict[] };
export type ColonyRole = { key: string; name: string; born: boolean };
/** One agent using another's work. `outlets`: set when it waits on the forecast proving itself, outlet by outlet. */
export type ColonyLink = { from: string; to: string; what: string; outlets: { name: string; on: boolean; days: number; missPct: number | null; lastWeekMissPct: number | null }[] | null };
export type Colony = {
  links: ColonyLink[];
  /** scored days a forecast needs before other agents use it */
  trustDays: number;
  agents: ColonyAgent[];
  board: { autonomyPct: number; atCeiling: number; jobs: number; items: number; touches: number; material: number; lessons: number };
  roles: ColonyRole[];
  groups: { name: string; flow: string; meets: string | null; roles: ColonyRole[] }[];
  nextReview: string;
  changes: LevelChange[];
  reviews: ReviewCard[];
};

type ReviewRow = { status: string; summary: string | null; payload: { agent?: string; ymd?: string; verdicts?: agentsLeader.Verdict[] } | null; action: string | null };

export async function loadColony(now = new Date()): Promise<Colony> {
  const [board, levels, lessons, paused, trust1, trust7, outlets, costs, reviewRows] = await Promise.all([
    agentsLeader.currentScoreboard({ db: prisma }, now),
    agentsLeader.readLevels(prisma),
    agentsLeader.readLessons(prisma),
    pausedAgents(prisma),
    loadTrust(prisma, 1, now),
    loadTrust(prisma, 7, now),
    prisma.outlet.findMany({ select: { id: true, name: true } }),
    prisma.$queryRaw<{ agent_key: string; usd: number }[]>`
      select agent_key, coalesce(sum(cost_usd), 0)::float as usd from agent_actions
      where at >= ${new Date(now.getTime() - 30 * DAY)} group by agent_key`,
    prisma.$queryRaw<ReviewRow[]>`
      select p.status, p.body->>'summary' as summary, p.payload,
        (select d.action from agent_decision d where d.proposal_id = p.id and d.decided_by is not null order by d.decided_at desc limit 1) as action
      from agent_proposal p where p.key like 'alreview:%' order by p.created_at desc limit 60`,
  ]);

  const costOf = new Map<string, number>();
  for (const c of costs) {
    const role = roleOfAutomation(c.agent_key);
    if (role) costOf.set(role.key, (costOf.get(role.key) ?? 0) + Number(c.usd));
  }

  const agents: ColonyAgent[] = ROLES.flatMap((r) => {
    if (!r.birth) return [];
    const kit = agentsLeader.KIT_JOBS[r.key] ?? {};
    const running = JOBS.filter((j) => j.agent === r.key).map((j) => j.id);
    const mine = board.jobs.filter((j) => j.agent === r.key);
    // a job on the runner with no run in the window (a monthly one) is still one of its jobs
    const quiet = running.filter((id) => !mine.some((j) => j.job === id)).map((id): agentsLeader.JobScore => {
      const { level, since } = agentsLeader.levelOf(levels, { [r.key]: r.birth!.level }, r.key, id);
      const spec = agentsLeader.specOf(r.key, id);
      return {
        key: agentsLeader.jobKey(r.key, id), agent: r.key, job: id, name: spec?.name ?? kit[id]?.name ?? id, level, since,
        ceiling: spec?.ceiling ?? kit[id]?.ceiling ?? "L1",
        runs: 0, ok: 0, held: 0, failed: 0, items: 0, lastRun: null, scored: 0, material: 0, touches: 0, cleanRuns: 0,
      };
    });
    const scores = [...mine, ...quiet].sort((a, b) => a.job.localeCompare(b.job));
    const jobs: ColonyJob[] = scores.map((j) => {
      const w = agentsLeader.specOf(r.key, j.job)?.window;
      return {
        job: j.job, name: j.name, level: j.level, ceiling: j.ceiling, runs: j.runs, failed: j.failed, items: j.items,
        scored: j.scored, material: j.material, touches: j.touches, cleanRuns: j.cleanRuns,
        window: w?.kind === "runs" ? w.n : null, when: kit[j.job]?.when ?? "", accept: kit[j.job]?.accept ?? "",
        next: agentsLeader.nextSteps(j),
      };
    });
    const sum = (f: (j: agentsLeader.JobScore) => number) => scores.reduce((s, j) => s + f(j), 0);
    const runs = sum((j) => j.runs), scored = sum((j) => j.scored), material = sum((j) => j.material);
    return [{
      key: r.key, name: r.name, bornOn: r.birth.on, jobs, planned: Object.keys(kit).filter((id) => !scores.some((j) => j.job === id)).length,
      runs, items: sum((j) => j.items), touches: sum((j) => j.touches), material,
      result: resultOf({ runs, ok: sum((j) => j.ok), scored, material }), autonomy: autonomyOf(jobs),
      week: jobs.some((j) => (LEVEL_INDEX[j.level] ?? 0) < 2) ? trainingWeek(r.birth.on, now) : null,
      costUsd: costOf.get(r.key) ?? 0, paused: paused[r.key] ?? null,
    }];
  });

  const nameOfJob = (agent: string, job: string) => agentsLeader.specOf(agent, job)?.name ?? agentsLeader.kitJob(agent, job)?.name ?? job;
  const changes = Object.entries(levels).map(([key, v]): LevelChange => {
    const [agent, job] = key.split("/");
    return { agent, job, name: nameOfJob(agent, job), level: v.level, since: v.since, why: v.why };
  }).sort((a, b) => b.since.localeCompare(a.since));

  const reviews = reviewRows.flatMap((p): ReviewCard[] => {
    const { agent, ymd, verdicts = [] } = p.payload ?? {};
    if (!agent || !ymd) return [];
    return [{ agent, ymd, verdicts, summary: p.summary ?? "", waiting: p.status === "open" || p.status === "held", status: reviewStatus(p.status, p.action, verdicts.some((v) => v.recommend === "promote")) }];
  });

  const roles: ColonyRole[] = ROLES.map((r) => ({ key: r.key, name: r.name, born: !!r.birth }));
  const links: ColonyLink[] = LINKS.map(({ horizon, ...l }) => ({
    ...l,
    outlets: horizon ? [...(horizon === 1 ? trust1 : trust7)].map(([id, t]) => ({
      name: outlets.find((o) => o.id === id)?.name ?? id, on: t.ok && !paused.forecaster, days: t.days, missPct: t.missPct, lastWeekMissPct: t.lastWeekMissPct,
    })).sort((a, b) => a.name.localeCompare(b.name)) : null,
  }));
  const all = agents.flatMap((a) => a.jobs);
  const total = (f: (a: ColonyAgent) => number) => agents.reduce((s, a) => s + f(a), 0);
  return {
    agents, roles, links, trustDays: TRUST_DAYS, changes, reviews, nextReview: nextReviewDay(now),
    groups: ROLE_GROUPS.map((g) => ({ ...g, roles: g.roles.flatMap((k) => roles.filter((r) => r.key === k)) })),
    board: {
      autonomyPct: board.autonomyPct, jobs: all.length, atCeiling: all.filter((j) => j.level === j.ceiling).length,
      items: total((a) => a.items), touches: total((a) => a.touches), material: total((a) => a.material), lessons: Object.keys(lessons).length,
    },
  };
}
