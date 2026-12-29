"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { AgentFace } from "./agent-face";
import type { TeamAgent, TeamJob } from "@/app/api/agents/team/route";

// The agents as a team (Gosamē's model, written for Celsius on 23 Dec 2026):
// one tile per role, grouped by area, with its level, what it does, what it
// has waiting on a person and when it last worked. A tile opens the agent's
// own page (/agents/<key>). Roles not born yet show what they will take on.

export type Team = { agents: TeamAgent[]; areas: readonly { key: string; label: string }[] };

export function useTeam(): { team: Team | null; error: string | null; reload: () => void } {
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    fetch("/api/agents/team")
      .then(async (r) => { if (!r.ok) throw new Error(); return (await r.json()) as Team; })
      .then((t) => { if (live) { setTeam(t); setError(null); } })
      .catch(() => { if (live) setError("Could not load the agents."); });
    return () => { live = false; };
  }, [n]);
  return { team, error, reload: () => setN((x) => x + 1) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Today 9:00 AM", "Yesterday 7:00 PM", "21 Dec, 10:00 AM" in Malaysia time. */
export function whenMyt(iso: string, now = new Date()): string {
  const t = new Date(new Date(iso).getTime() + 8 * 3_600_000);
  const today = new Date(now.getTime() + 8 * 3_600_000);
  const h = t.getUTCHours(), m = t.getUTCMinutes();
  const clock = `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  const day = (d: Date) => d.toISOString().slice(0, 10);
  if (day(t) === day(today)) return `Today ${clock}`;
  if (day(t) === day(new Date(today.getTime() - 86_400_000))) return `Yesterday ${clock}`;
  return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}, ${clock}`;
}

export const LEVEL_WORDS: Record<string, string> = {
  L0: "Watching only",
  L1: "Asks before it acts",
  L2: "Acts, people see what it flags",
  L3: "Acts on its own",
};

export function LevelChip({ level }: { level: string | null }) {
  if (!level) return <span className="rounded-full bg-sunken px-2 py-0.5 text-xs text-text-3">Not born yet</span>;
  const tone = level === "L3" ? "bg-ok-soft text-ok-text" : level === "L2" ? "bg-info-soft text-info-text" : "bg-sunken text-text-2";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${tone}`} title={LEVEL_WORDS[level]}>{level} · {LEVEL_WORDS[level] ?? level}</span>;
}

export function RunStatus({ job }: { job: TeamJob }) {
  if (!job.runs) return <span className="text-xs text-text-3">Planned</span>;
  if (!job.last) return <span className="text-xs text-text-3">Not run yet</span>;
  const tone = job.last.status === "failed" ? "text-danger-text" : job.last.status === "held" ? "text-warn-text" : "text-text-2";
  const word = job.last.status === "failed" ? "Failed" : job.last.status === "held" ? "Held by its checks" : job.last.status === "running" ? "Running" : "Ran";
  return <span className={`text-xs ${tone}`}>{word} · {whenMyt(job.last.at)}</span>;
}

export function TeamView() {
  const { team, error } = useTeam();
  if (error) return (
    <div className="flex items-center gap-2 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger-text"><AlertTriangle className="h-4 w-4" /> {error}</div>
  );
  if (!team) return <div className="py-12 text-center text-sm text-text-3">Loading the team…</div>;
  const born = team.agents.filter((a) => a.born).length;
  const waiting = team.agents.reduce((s, a) => s + a.waiting, 0);
  const failed = team.agents.reduce((s, a) => s + a.week.failed, 0);
  return (
    <div>
      <p className="mb-5 text-sm text-text-2">
        {born} of {team.agents.length} agents are working. {waiting === 0 ? "Nothing waits on you." : `${waiting} card${waiting === 1 ? "" : "s"} wait on you.`}
        {failed > 0 && <span className="text-danger-text"> {failed} run{failed === 1 ? "" : "s"} failed this week.</span>}
      </p>
      {team.areas.map((area) => {
        const agents = team.agents.filter((a) => a.area === area.key);
        if (!agents.length) return null;
        return (
          <section key={area.key} className="mb-6">
            <h2 className="mb-2 text-sm font-semibold text-text">{area.label}</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {agents.map((a) => <AgentTile key={a.key} agent={a} />)}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function AgentTile({ agent: a }: { agent: TeamAgent }) {
  const running = a.jobs.filter((j) => j.runs).length;
  return (
    <Link href={`/agents/${a.key}`} className={`group flex flex-col rounded-card border bg-surface px-4 py-3 hover:bg-sunken ${a.urgent ? "border-danger-text/50" : "border-line"} ${a.born ? "" : "opacity-70"}`}>
      <div className="flex items-start justify-between gap-2">
        <span className="flex items-center gap-2.5 font-semibold text-text"><AgentFace agentKey={a.key} size={32} born={!!a.born} />{a.name}</span>
        <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-text-3 group-hover:text-text" />
      </div>
      <div className="mt-1"><LevelChip level={a.born?.level ?? null} /></div>
      <p className="mt-2 line-clamp-2 text-sm text-text-2">{a.does}</p>
      <div className="mt-auto flex flex-wrap gap-x-3 gap-y-1 pt-2 text-xs text-text-3">
        {a.born ? <span>{running} job{running === 1 ? "" : "s"} running</span> : <span>Not born yet</span>}
        {a.waiting > 0 && <span className={a.urgent ? "font-medium text-danger-text" : "font-medium text-text"}>{a.waiting} waiting on you</span>}
        {a.week.failed > 0 && <span className="text-danger-text">{a.week.failed} failed this week</span>}
        {a.lastAt && <span>Last {whenMyt(a.lastAt)}</span>}
      </div>
    </Link>
  );
}
