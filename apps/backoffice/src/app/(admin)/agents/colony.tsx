"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarClock, Check, Circle } from "lucide-react";
import type { ColonyView } from "@/app/api/agents/colony/route";
import { LEVEL_WORDS, useTeam, type Team } from "./team";

// The agents as a company (Gosamē's Colony, written for Celsius on 30 Dec
// 2026, Ammar: "add the agents colony in celsius aswell"). Overview: the goal
// and its numbers, the Agents Leader's desk, the levels and what the agents
// cost. Jobs: every job's level, how close it is to the next and every level
// change. Performance: the Agents Leader's reviews every other Monday and what
// a review would say now. The Team tab is ./team.tsx.

export function useColony(): { colony: ColonyView | null; error: string | null } {
  const [colony, setColony] = useState<ColonyView | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/agents/colony")
      .then(async (r) => { if (!r.ok) throw new Error(); return (await r.json()) as ColonyView; })
      .then((c) => { if (live) setColony(c); })
      .catch(() => { if (live) setError("Could not load the agents' records."); });
    return () => { live = false; };
  }, []);
  return { colony, error };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayWords = (ymd: string) => (ymd ? `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}` : "");
const inDays = (ymd: string) => {
  const today = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
  const d = Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`;
};
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-MY")} ${n === 1 ? one : many}`;

/** The levels in plain words (charter § 3). */
const LEVELS = [
  { name: "Human-led", words: "a person does the job; an agent may help" },
  { name: "Assisted", words: "the agent drafts, a person approves each one" },
  { name: "Supervised", words: "the agent acts, a person handles only what it flags" },
  { name: "Autonomous", words: "the agent runs it alone, checked afterwards" },
];
const LEVEL_FILL = ["bg-sunken text-text", "bg-line-2 text-text", "bg-ok-soft text-ok-text", "bg-ok-text text-surface"];

function Card({ title, sub, children, className = "" }: { title: string; sub?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4 ${className}`}>
      <div>
        <h2 className="text-sm font-semibold text-text">{title}</h2>
        {sub && <p className="mt-0.5 text-sm text-text-2">{sub}</p>}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: "warn" | "danger" }) {
  return (
    <div className="flex flex-col rounded-ctl bg-sunken px-3 py-2.5">
      <span className="text-xs text-text-3">{label}</span>
      <span className={`text-xl font-semibold tabular-nums ${tone === "danger" ? "text-danger-text" : tone === "warn" ? "text-warn-text" : "text-text"}`}>{value}</span>
      {note && <span className="text-xs text-text-2">{note}</span>}
    </div>
  );
}

function Loading({ error }: { error: string | null }) {
  if (error) return <div className="flex items-center gap-2 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger-text"><AlertTriangle className="h-4 w-4" /> {error}</div>;
  return <div className="py-12 text-center text-sm text-text-3">Loading…</div>;
}

// ─── Overview ──────────────────────────────────────────────────────────────

export function ColonyOverview() {
  const { team, error: teamError } = useTeam();
  const { colony, error } = useColony();
  if (!team || !colony) return <Loading error={error ?? teamError} />;
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 flex-col gap-4">
        <Goal team={team} colony={colony} />
        <CostValue colony={colony} />
      </div>
      <LeaderDesk colony={colony} />
    </div>
  );
}

function Goal({ team, colony }: { team: Team; colony: ColonyView }) {
  const working = team.agents.filter((a) => a.born);
  const jobs = working.flatMap((a) => a.jobs.filter((j) => j.runs));
  const planned = team.agents.reduce((n, a) => n + a.jobs.filter((j) => !j.runs).length, 0);
  const by = [0, 1, 2, 3].map((l) => jobs.filter((j) => j.level === `L${l}`).length);
  const b = colony.board;
  return (
    <Card title="The goal" sub="Every recurring piece of work at Celsius runs on agents, managed by exception, so the outlets grow without HQ growing.">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <Tile label="Agents" value={working.length} note={`of ${team.agents.length} roles`} />
        <Tile label="Jobs" value={jobs.length} note={planned ? `${planned} more planned` : "none planned"} />
        <Tile label="Autonomy" value={`${b.autonomyPct}%`} note="work at L2 or L3" />
        <Tile label="Work done" value={b.items.toLocaleString("en-MY")} note="items in 2 weeks" />
        <Tile label="Decided by people" value={b.touches.toLocaleString("en-MY")} note="cards in 2 weeks" />
        <Tile label="Runs failed" value={b.failed} note={`of ${plural(b.runs, "run")}`} tone={b.failed ? "danger" : undefined} />
      </div>
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap justify-between gap-x-3 text-xs text-text-2">
          <span>{plural(jobs.length, "job")} by level</span>
          <span>At their ceiling: {b.atCeiling} of {jobs.length}</span>
        </p>
        <div className="flex h-7 overflow-hidden rounded-ctl border border-line" role="img" aria-label={by.map((n, l) => `L${l}: ${n}`).join(", ")}>
          {by.map((n, l) => n > 0 && (
            <span key={l} style={{ flex: n }} className={`flex min-w-[52px] items-center justify-center text-xs font-semibold ${LEVEL_FILL[l]}`}>L{l} · {n}</span>
          ))}
        </div>
        <ul className="grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
          {LEVELS.map((v, l) => (
            <li key={l} className="flex flex-col"><span className="font-semibold text-text">L{l} {v.name}</span><span className="text-text-3">{v.words}</span></li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

function LeaderDesk({ colony }: { colony: ColonyView }) {
  const climbing = colony.jobs.filter((j) => j.next.to).map((j) => ({ j, met: j.next.steps.filter((s) => s.done).length, of: j.next.steps.length }));
  const ready = climbing.filter((x) => x.of > 0 && x.met === x.of);
  const closest = [...climbing].sort((a, b) => b.met / Math.max(1, b.of) - a.met / Math.max(1, a.of) || b.j.cleanRuns - a.j.cleanRuns)[0];
  const rows: [string, ReactNode][] = [
    ["Ready to move up", ready.length ? ready.map((x) => `${x.j.agent} ${x.j.job}`).join(", ") : "None yet"],
    ...(!ready.length && closest ? [["Closest", <>{closest.j.name}<span className="block text-xs font-normal text-text-3">{closest.met} of {closest.of} met for {closest.j.next.to}</span></>] as [string, ReactNode]] : []),
    ["Lessons kept", colony.lessons ? plural(colony.lessons, "lesson") : "None yet"],
    ["Level changes", colony.changes.length ? plural(colony.changes.length, "change") : "None yet"],
    ["Last review", colony.lastReview ? dayWords(colony.lastReview) : "None yet"],
  ];
  return (
    <Card title="Agents Leader" sub="Manages the agents: keeps the scoreboard, reviews every job, promotes and demotes.">
      {colony.nextReview && (
        <div className="flex flex-col gap-0.5 rounded-ctl bg-sunken px-3.5 py-3">
          <span className="flex items-center gap-1.5 text-xs text-text-3"><CalendarClock className="h-3.5 w-3.5" />Next review</span>
          <span className="text-base font-semibold text-text">{dayWords(colony.nextReview)} · {inDays(colony.nextReview)}</span>
          <span className="text-xs text-text-2">Every other Monday. A job moves up only when its written conditions hold, with Undo.</span>
        </div>
      )}
      <dl className="flex flex-col divide-y divide-line text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-3 py-2 first:pt-0">
            <dt className="shrink-0 text-text-2">{k}</dt>
            <dd className="min-w-0 text-right font-medium text-text">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-text-3">A failed check or a material correction moves a job down at once.</p>
      <Link href="/agents/agents-leader" className="mt-auto text-sm font-medium text-text underline underline-offset-2">Open the Agents Leader</Link>
    </Card>
  );
}

function CostValue({ colony }: { colony: ColonyView }) {
  const total = colony.cost30.reduce((s, c) => s + c.rm, 0);
  return (
    <Card title="What they cost" sub={`Model use in the last 30 days: RM ${total.toFixed(2)}. Most jobs read records and use no model at all.`}>
      {colony.cost30.length === 0 ? <p className="text-sm text-text-2">No runs recorded yet.</p> : (
        <ul className="divide-y divide-line text-sm">
          {colony.cost30.map((c) => (
            <li key={c.agent} className="flex items-center justify-between gap-3 py-1.5">
              <Link href={`/agents/${c.agent}`} className="text-text hover:underline">{c.agentName}</Link>
              <span className="tabular-nums text-text-2">{plural(c.runs, "run")} · RM {c.rm.toFixed(2)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ─── Jobs ──────────────────────────────────────────────────────────────────

export function ColonyJobs() {
  const { team, error: teamError } = useTeam();
  const { colony, error } = useColony();
  if (!team || !colony) return <Loading error={error ?? teamError} />;
  const score = new Map(colony.jobs.map((j) => [`${j.agent}/${j.job}`, j]));
  return (
    <div className="flex flex-col gap-6">
      {team.agents.filter((a) => a.born).map((a) => (
        <section key={a.key}>
          <h2 className="mb-2 text-sm font-semibold text-text"><Link href={`/agents/${a.key}`} className="hover:underline">{a.name}</Link></h2>
          <div className="overflow-hidden rounded-card border border-line bg-surface">
            {a.jobs.filter((j) => j.runs).map((j) => {
              const s = score.get(`${a.key}/${j.id}`);
              return (
                <div key={j.id} className="grid gap-2 border-b border-line px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text"><span className="mr-1.5 text-text-3">{j.id}</span>{j.name}</p>
                    <p className="text-xs text-text-3">{j.level ?? "L1"}, {LEVEL_WORDS[j.level ?? "L1"]?.toLowerCase()} · can reach {j.ceiling} · {j.when}</p>
                    <p className="mt-1 text-xs text-text-2">
                      {s ? `${plural(s.runs, "run")} in 2 weeks, ${s.cleanRuns} clean in a row${s.failed ? `, ${s.failed} failed` : ""}${s.touches ? `, ${plural(s.touches, "card")} decided by people` : ""}` : "No runs in the last 2 weeks"}
                    </p>
                  </div>
                  <div className="min-w-0">
                    {s?.next.to ? (
                      <>
                        <p className="text-xs font-medium text-text-2">For {s.next.to}</p>
                        <ul className="mt-1 space-y-0.5 text-xs">
                          {s.next.steps.map((st, i) => (
                            <li key={i} className={`flex items-start gap-1.5 ${st.done ? "text-ok-text" : "text-text-2"}`}>
                              {st.done ? <Check className="mt-px h-3.5 w-3.5 shrink-0" /> : <Circle className="mt-px h-3.5 w-3.5 shrink-0" />}{st.label}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : <p className="text-xs text-text-3">{s ? "At its ceiling" : "Its record starts with its first run"}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      <section>
        <h2 className="mb-2 text-sm font-semibold text-text">Every level change</h2>
        {colony.changes.length === 0 ? (
          <p className="rounded-card border border-dashed border-line-2 bg-surface px-4 py-6 text-sm text-text-2">No job has moved yet. Every job starts where its birth kit says.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface text-sm">
            {colony.changes.map((c) => (
              <li key={`${c.agent}/${c.job}`} className="px-4 py-2.5">
                <span className="font-medium text-text">{c.agentName} {c.job} {c.name}</span>
                <span className="text-text-2"> → {c.level}, {dayWords(c.since.slice(0, 10))}</span>
                {c.why && <p className="text-xs text-text-3">{c.why}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// ─── Performance ───────────────────────────────────────────────────────────

export function ColonyPerformance() {
  const { colony, error } = useColony();
  if (!colony) return <Loading error={error} />;
  const verdicts = colony.jobs.map((j) => ({ j, v: j.verdict }));
  const promote = verdicts.filter((x) => x.v.recommend === "promote");
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="If the review ran now" sub={colony.jobs.length ? `${plural(promote.length, "job")} would move up; the rest hold.` : "No job has run in the last 2 weeks yet."}>
        <ul className="divide-y divide-line text-sm">
          {verdicts.map(({ j, v }) => (
            <li key={j.key} className="py-2">
              <p className="font-medium text-text">{j.agent} {j.job} {j.name} <span className={v.recommend === "promote" ? "text-ok-text" : "text-text-3"}>· {v.recommend === "promote" ? `move up to ${v.to}` : `hold at ${v.level}`}</span></p>
              {v.why.length > 0 && <p className="text-xs text-text-3">{v.why.join("; ")}</p>}
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Reviews" sub={colony.nextReview ? `Every other Monday. Next: ${dayWords(colony.nextReview)}, ${inDays(colony.nextReview)}.` : "Every other Monday."}>
        {colony.reviews.length === 0 ? <p className="text-sm text-text-2">No review yet. The first one comes on the next review day.</p> : (
          <ul className="divide-y divide-line text-sm">
            {colony.reviews.map((r) => (
              <li key={`${r.agent}:${r.ymd}`} className="py-2">
                <p className="font-medium text-text"><Link href={`/agents/${r.agent}`} className="hover:underline">{r.agentName}</Link> <span className="font-normal text-text-3">· {dayWords(r.ymd)} · {r.status === "decided" ? "decided" : r.status === "open" ? "waiting on you" : r.status}</span></p>
                {r.summary && <p className="text-xs text-text-2">{r.summary}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
