import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { JOBS, ROLES, ROLE_AREAS, bornLevels, agentsLeader } from "@celsius/agents";

export const dynamic = "force-dynamic";

// GET /api/agents/team — the agents as a team, for /agents › Team and each
// agent's own page: every role with its level, its jobs (from its birth kit,
// with what runs and what is still planned), each job's last run, the week's
// runs and what it has waiting on a person. Owners and admins only, like the
// rest of /agents. Reads only.

type LastRun = { agent: string; job: string; started_at: Date; status: string; items: number; note: string | null };
type WeekRow = { agent: string; runs: number; failed: number; held: number };
type WaitRow = { agent: string; waiting: number; urgent: number };

export type TeamJob = {
  id: string; name: string; when: string; accept: string; ceiling: string; level: string | null;
  /** has code on the runner; a kit job without it is planned */
  runs: boolean;
  last: { at: string; status: string; items: number; note: string | null } | null;
};
export type TeamAgent = {
  key: string; name: string; area: string; areaLabel: string; does: string; measuredBy: string; limits: string[];
  born: { level: string; on: string; kit: string } | null;
  jobs: TeamJob[];
  week: { runs: number; failed: number; held: number };
  waiting: number; urgent: number;
  lastAt: string | null;
};

export async function GET() {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (user.role !== "OWNER" && user.role !== "ADMIN") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const [last, week, wait, levels] = await Promise.all([
      prisma.$queryRaw<LastRun[]>`
        select distinct on (agent, job) agent, job, started_at, status, items, note
        from agent_run order by agent, job, started_at desc`,
      prisma.$queryRaw<WeekRow[]>`
        select agent, count(*)::int as runs,
               count(*) filter (where status = 'failed')::int as failed,
               count(*) filter (where status = 'held')::int as held
        from agent_run where started_at >= ${since} group by agent`,
      prisma.$queryRaw<WaitRow[]>`
        select agent, count(*)::int as waiting,
               count(*) filter (where body->>'attention' = 'danger')::int as urgent
        from agent_proposal where status in ('open', 'held') group by agent`,
      agentsLeader.readLevels(prisma),
    ]);
    const born = bornLevels();
    const lastBy = new Map(last.map((r) => [`${r.agent}/${r.job}`, r]));
    const weekBy = new Map(week.map((r) => [r.agent, r]));
    const waitBy = new Map(wait.map((r) => [r.agent, r]));
    const areaLabel = Object.fromEntries(ROLE_AREAS.map((a) => [a.key, a.label]));

    const agents: TeamAgent[] = ROLES.map((r) => {
      const kit = agentsLeader.KIT_JOBS[r.key] ?? {};
      const running = new Set(JOBS.filter((j) => j.agent === r.key).map((j) => j.id));
      const ids = [...new Set([...Object.keys(kit), ...running])];
      const jobs: TeamJob[] = ids.map((id) => {
        const k = kit[id];
        const spec = agentsLeader.specOf(r.key, id);
        const l = lastBy.get(`${r.key}/${id}`);
        return {
          id, name: spec?.name ?? k?.name ?? id, when: k?.when ?? "", accept: k?.accept ?? "",
          ceiling: spec?.ceiling ?? k?.ceiling ?? "L1",
          level: r.birth ? agentsLeader.levelOf(levels, born, r.key, id).level : null,
          runs: running.has(id),
          last: l ? { at: l.started_at.toISOString(), status: l.status, items: l.items, note: l.note } : null,
        };
      });
      const lastAt = jobs.map((j) => j.last?.at ?? "").sort().at(-1) || null;
      const w = weekBy.get(r.key);
      return {
        key: r.key, name: r.name, area: r.area, areaLabel: areaLabel[r.area] ?? r.area, does: r.does, measuredBy: r.measuredBy,
        limits: [...r.limits], born: r.birth ? { ...r.birth } : null, jobs,
        week: { runs: w?.runs ?? 0, failed: w?.failed ?? 0, held: w?.held ?? 0 },
        waiting: waitBy.get(r.key)?.waiting ?? 0, urgent: waitBy.get(r.key)?.urgent ?? 0, lastAt,
      };
    });
    return NextResponse.json({ agents, areas: ROLE_AREAS });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
