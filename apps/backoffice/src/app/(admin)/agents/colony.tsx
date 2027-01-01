"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, CalendarClock, Check, ChevronDown, Circle, TrendingDown, TrendingUp } from "lucide-react";
import { KeyNumber } from "@/components/ui/key-number";
import type { Colony, ColonyAgent, ColonyJob, ColonyRole } from "@/lib/agents/colony";
import { TRAINING_WEEKS, clusters } from "@/lib/agents/colony-math";
import { AgentFace } from "./agent-face";

// The agents colony (Gosamē's Colony, for Celsius): the agents as a company.
// Overview: the goal and its numbers, the Agents Leader's desk, the rubric,
// the training clock and cost. Team adds the team map and the roles to come
// under the agents' tiles. Jobs: every job's level and every change to one.
// Performance: the reviews every two weeks, and what one would say today.

export function useColony(on: boolean): { colony: Colony | null; error: string | null; reload: () => void } {
  const [colony, setColony] = useState<Colony | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    let live = true;
    fetch("/api/agents/colony")
      .then(async (r) => { if (!r.ok) throw new Error(); return (await r.json()) as Colony; })
      .then((c) => { if (live) { setColony(c); setError(null); } })
      .catch(() => { if (live) setError("Could not load the colony. Refresh to try again."); });
    return () => { live = false; };
  }, [on, n]);
  const reload = useCallback(() => setN((x) => x + 1), []);
  return { colony, error, reload };
}

export function ColonyState({ error }: { error: string | null }) {
  return error
    ? <div role="alert" className="flex items-center gap-2 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger-text"><AlertTriangle className="h-4 w-4 shrink-0" /> {error}</div>
    : <div className="py-12 text-center text-sm text-text-3">Loading the colony…</div>;
}

// ─── words and parts ──────────────────────────────────────────────────

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-MY")} ${n === 1 ? one : many}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const mytYmd = (t: number) => new Date(t + 8 * 3_600_000).toISOString().slice(0, 10);
/** "Mon 11 Jan" from a day or a moment, in Malaysia time */
function dayWords(at: string): string {
  const d = new Date(`${at.length === 10 ? at : mytYmd(Date.parse(at))}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
function inDays(ymd: string): string {
  const d = Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${mytYmd(Date.now())}T00:00:00Z`)) / 86_400_000);
  return d <= 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`;
}
const usd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
const levelNum = (l: string) => Number(l.slice(1)) || 0;
const metOf = (j: ColonyJob) => j.next.steps.filter((s) => s.done).length;
const isReady = (j: ColonyJob) => !!j.next.to && metOf(j) === j.next.steps.length;

/** The charter's four levels (docs/agents/agents-charter.md § 3). */
const LEVELS = [
  { name: "Human-led", words: "a person does the job; an agent may help" },
  { name: "Assisted", words: "the agent drafts, a person approves each one" },
  { name: "Supervised", words: "the agent acts, a person handles only exceptions" },
  { name: "Autonomous", words: "the agent runs it alone, audited" },
];
const LEVEL_FILL = ["var(--sunken)", "color-mix(in srgb, var(--text) 14%, var(--surface))", "color-mix(in srgb, var(--ok) 38%, var(--surface))", "color-mix(in srgb, var(--ok) 70%, var(--surface))"];

function Panel({ title, sub, right, children, id }: { title: string; sub?: ReactNode; right?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="min-w-0 rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-text">{title}</h2>
          {sub && <p className="mt-0.5 text-xs text-text-2">{sub}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Pill({ tone, children }: { tone: "ok" | "warn" | "neutral"; children: ReactNode }) {
  const c = tone === "ok" ? "bg-ok-soft text-ok-text" : tone === "warn" ? "bg-warn-soft text-warn-text" : "bg-sunken text-text-2";
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{children}</span>;
}

/** A job's level as four steps: reached ones filled, the rest up to its ceiling open, above it dashed. */
function Ladder({ level, ceiling }: { level: string; ceiling: string }) {
  const n = levelNum(level), c = levelNum(ceiling);
  return (
    <span role="img" aria-label={`${level}, can reach ${ceiling}`} className="inline-flex shrink-0 items-center gap-[3px]">
      {[0, 1, 2, 3].map((i) => <span key={i} className={`h-2.5 w-4 rounded-[3px] border ${i <= n ? "border-text bg-text" : i <= c ? "border-line-2 bg-sunken" : "border-dashed border-line-2"}`} />)}
      <span className="ml-1.5 font-mono text-xs font-semibold text-text">{level}</span>
    </span>
  );
}

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="block h-1.5 w-full max-w-[90px] overflow-hidden rounded-full bg-sunken"><span className="block h-full bg-text-2" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></span>
      <span className="w-7 shrink-0 font-mono text-text">{label}</span>
    </span>
  );
}

// ─── Overview ─────────────────────────────────────────────────────────

export function Overview({ colony }: { colony: Colony }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]"><Goal colony={colony} /><LeaderDesk colony={colony} /></div>
      <Rubric agents={colony.agents} />
      <div className="grid gap-4 lg:grid-cols-2"><TrainingClock agents={colony.agents} /><Cost agents={colony.agents} /></div>
    </div>
  );
}

function Goal({ colony }: { colony: Colony }) {
  const jobs = colony.agents.flatMap((a) => a.jobs), b = colony.board;
  const planned = colony.agents.reduce((n, a) => n + a.planned, 0);
  const by = LEVELS.map((_, l) => jobs.filter((j) => levelNum(j.level) === l).length);
  return (
    <Panel title="The goal" sub="Celsius runs more outlets without growing HQ: every recurring job done by an agent, managed by exception.">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KeyNumber label="Agents at work" value={String(colony.agents.length)} note={`of ${colony.roles.length} roles`} />
        <KeyNumber label="Jobs running" value={String(b.jobs)} note={planned ? `${planned} more planned` : "none still to come"} />
        <KeyNumber label="Autonomy" value={`${b.autonomyPct}%`} note="of work done at L2 or L3" />
        <KeyNumber label="Work done" value={b.items.toLocaleString("en-MY")} note="items in 2 weeks" />
      </div>
      <p className="mt-3 text-sm text-text-2">
        {b.touches === 0 ? "No card has been answered by a person in the last 2 weeks." : `People answered ${plural(b.touches, "card")} in 2 weeks and corrected ${plural(b.material, "mistake")}.`}
      </p>
      <div className="mt-5">
        <p className="mb-2 flex flex-wrap justify-between gap-x-3 text-xs text-text-2"><span>{plural(jobs.length, "job")} by level</span><span>{b.atCeiling} at their top level</span></p>
        <div role="img" aria-label={by.map((n, l) => `L${l}: ${n}`).join(", ")} className="flex h-7 overflow-hidden rounded-ctl border border-line">
          {by.map((n, l) => n > 0 && <span key={l} style={{ flex: n, background: LEVEL_FILL[l] }} className="flex min-w-[56px] items-center justify-center font-mono text-xs font-semibold text-text">L{l} · {n}</span>)}
        </div>
        <ul className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
          {LEVELS.map((v, l) => <li key={v.name}><span className="block font-semibold text-text">L{l} {v.name}</span><span className="text-text-2">{v.words}</span></li>)}
        </ul>
      </div>
    </Panel>
  );
}

function LeaderDesk({ colony }: { colony: Colony }) {
  const jobs = colony.agents.flatMap((a) => a.jobs.filter((j) => j.next.to).map((j) => ({ a, j, share: metOf(j) / Math.max(1, j.next.steps.length), clean: j.window ? Math.min(1, j.cleanRuns / j.window) : 0 })));
  const ready = jobs.filter((x) => isReady(x.j));
  const closest = [...jobs].sort((x, y) => y.share - x.share || y.clean - x.clean)[0];
  const paused = colony.agents.filter((a) => a.paused);
  const last = colony.reviews.map((r) => r.ymd).sort().at(-1);
  const rows: [string, ReactNode][] = [["Ready to move up", ready.length ? ready.map((x) => `${x.a.name} ${x.j.job}`).join(", ") : "None yet"]];
  if (!ready.length && closest) rows.push(["Closest", <>{closest.j.name}<span className="block text-xs font-normal text-text-3">{closest.a.name} · {metOf(closest.j)} of {closest.j.next.steps.length} met for {closest.j.next.to}</span></>]);
  rows.push(["Lessons kept", colony.board.lessons || "None yet"], ["Last review", last ? dayWords(last) : "None yet"]);
  if (paused.length) rows.push(["Paused", paused.map((a) => a.name).join(", ")]);
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <AgentFace agentKey="agents-leader" size={44} />
        <div><Link href="/agents/agents-leader" className="font-semibold text-text hover:underline">Agents Leader</Link><p className="text-xs text-text-2">Manages all the agents</p></div>
      </div>
      <div className="rounded-ctl bg-sunken px-3.5 py-3">
        <p className="flex items-center gap-1.5 text-xs text-text-2"><CalendarClock aria-hidden className="h-3.5 w-3.5" />Next review</p>
        <p className="mt-0.5 text-lg font-semibold text-text">{dayWords(colony.nextReview)}</p>
        <p className="text-xs text-text-2">{inDays(colony.nextReview)}, then every 2 weeks</p>
      </div>
      <dl className="divide-y divide-line text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex items-start justify-between gap-3 py-2"><dt className="shrink-0 text-text-2">{k}</dt><dd className="min-w-0 text-right font-medium text-text">{v}</dd></div>)}
      </dl>
      <p className="text-xs text-text-2">It promotes a job once every condition is met, and you can undo it. Money jobs and its own jobs wait for you. A corrected mistake or a failed run moves a job above L1 down at once.</p>
      <Link href="/agents?tab=performance" className="mt-auto inline-flex min-h-9 items-center gap-1 text-sm font-medium text-text-2 hover:text-text">Performance <ArrowRight aria-hidden className="h-3.5 w-3.5" /></Link>
    </section>
  );
}

const CORNERS = [
  ["left-[3%] top-[4%]", "Free but thin", "narrow it, or demote"],
  ["right-[3%] top-[4%] text-right", "Stars", "clone to the next outlet"],
  ["left-[3%] bottom-[4%]", "In training", "8 weeks, then rethink"],
  ["right-[3%] bottom-[4%] text-right", "Ready to trust more", "give it a checker, promote"],
];

/** Result across, autonomy up; the line across the middle is L2. */
function Rubric({ agents }: { agents: ColonyAgent[] }) {
  const placed = agents.filter((a) => a.result != null), quiet = agents.filter((a) => a.result == null);
  return (
    <Panel title="Where each agent stands" sub="Result is the share of clean runs until outcomes are recorded. Autonomy is the level its jobs have earned.">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* too small on a phone: a group of tiles spills into the next level, so there the table says it alone */}
        <div className="hidden min-w-0 gap-2 sm:flex">
          <div aria-hidden className="flex w-5 flex-col-reverse justify-around text-center font-mono text-xs text-text-3">{["L0", "L1", "L2", "L3"].map((l) => <span key={l}>{l}</span>)}</div>
          <div className="min-w-0 flex-1">
            <div className="relative aspect-[16/9] w-full overflow-hidden rounded-ctl border border-line">
              <span aria-hidden className="absolute right-0 top-0 h-1/2 w-1/2 bg-ok-soft opacity-40" />
              <span aria-hidden className="absolute inset-x-0 top-1/2 border-t border-line-2" />
              <span aria-hidden className="absolute inset-x-0 top-1/4 border-t border-dashed border-line" />
              <span aria-hidden className="absolute inset-x-0 top-3/4 border-t border-dashed border-line" />
              <span aria-hidden className="absolute inset-y-0 left-1/2 border-l border-line-2" />
              {CORNERS.map(([pos, name, what]) => <span key={name} aria-hidden className={`absolute max-w-[45%] text-xs ${pos}`}><span className="block font-semibold text-text-2">{name}</span><span className="block text-text-3">{what}</span></span>)}
              {clusters(placed).map((c) => (
                <div key={c.agents.map((a) => a.key).join()} className="absolute flex w-max max-w-[46%] flex-wrap justify-center gap-1"
                  style={{ left: `${c.x}%`, top: `${100 - c.y}%`, transform: `translate(${c.x > 70 ? "-100%" : c.x < 30 ? "0%" : "-50%"}, ${c.y % 25 >= 12.5 ? "-8%" : "-92%"})` }}>
                  {c.agents.map((a) => <Link key={a.key} href={`/agents/${a.key}`} title={`${a.name}: result ${a.result}, autonomy ${a.autonomy}`} aria-label={a.name}><AgentFace agentKey={a.key} size={28} dim={!!a.paused} /></Link>)}
                </div>
              ))}
            </div>
            <p aria-hidden className="mt-1.5 flex justify-between text-xs text-text-3"><span>0</span><span>Result</span><span>100</span></p>
          </div>
        </div>
        <div>
          <table className="w-full text-xs">
            <thead><tr className="border-b border-line text-left text-text-3"><th scope="col" className="pb-1.5 font-normal">Agent</th><th scope="col" className="pb-1.5 font-normal">Result</th><th scope="col" className="pb-1.5 font-normal">Autonomy</th></tr></thead>
            <tbody className="divide-y divide-line">
              {[...placed].sort((x, y) => y.autonomy - x.autonomy || (y.result ?? 0) - (x.result ?? 0)).map((a) => (
                <tr key={a.key}>
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal"><Link href={`/agents/${a.key}`} className="flex items-center gap-2 text-text hover:underline"><AgentFace agentKey={a.key} size={22} />{a.name}</Link></th>
                  <td className="py-1.5 pr-2"><Bar value={a.result ?? 0} label={String(a.result)} /></td>
                  <td className="py-1.5"><Bar value={a.autonomy} label={`L${Math.min(3, Math.floor(a.autonomy / 25))}`} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {quiet.length > 0 && <p className="mt-2 text-xs text-text-3">No runs in 2 weeks, so not placed: {quiet.map((a) => a.name).join(", ")}.</p>}
        </div>
      </div>
    </Panel>
  );
}

function TrainingClock({ agents }: { agents: ColonyAgent[] }) {
  return (
    <Panel title="Training clock" sub={`Each job has ${TRAINING_WEEKS} weeks to learn. If people still fix its work after that, it gets redesigned.`}>
      <ul className="divide-y divide-line">
        {agents.map((a) => {
          const below = a.jobs.filter((j) => levelNum(j.level) < 2).length, late = (a.week ?? 0) > TRAINING_WEEKS;
          return (
            <li key={a.key} className="flex items-center gap-3 py-2 text-sm">
              <AgentFace agentKey={a.key} size={26} />
              <span className="w-28 shrink-0 truncate text-text sm:w-32">{a.name}</span>
              <span aria-hidden className="flex min-w-0 flex-1 gap-[3px]">{a.week != null && Array.from({ length: TRAINING_WEEKS }, (_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i < a.week! ? (late ? "bg-danger" : "bg-text-2") : "bg-sunken"}`} />)}</span>
              <span className={`w-24 shrink-0 text-right text-xs ${late ? "text-danger-text" : "text-text-2"}`}>{a.week == null ? "All at L2 or above" : <>{late ? `Past ${TRAINING_WEEKS} weeks` : `Week ${a.week}`}<span className="block text-text-3">{plural(below, "job")} below L2</span></>}</span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Cost({ agents }: { agents: ColonyAgent[] }) {
  return (
    <Panel title="Cost against work" sub="Model cost logged by the automations each agent took over, in US dollars.">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-line text-left text-xs text-text-3"><th scope="col" className="pb-2 font-normal">Agent</th><th scope="col" className="pb-2 text-right font-normal">Cost, 30 days</th><th scope="col" className="pb-2 text-right font-normal">Work, 2 weeks</th></tr></thead>
        <tbody className="divide-y divide-line">
          {[...agents].sort((x, y) => y.costUsd - x.costUsd || y.items - x.items).map((a) => (
            <tr key={a.key}>
              <td className="py-2"><span className="flex items-center gap-2 text-text"><AgentFace agentKey={a.key} size={22} />{a.name}</span></td>
              <td className="py-2 text-right font-mono text-text">{usd(a.costUsd)}</td>
              <td className="py-2 text-right text-text-2">{plural(a.items, "item")}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr className="border-t border-line-2 font-semibold text-text"><th scope="row" className="pt-2 text-left">All agents</th><td className="pt-2 text-right font-mono">{usd(agents.reduce((s, a) => s + a.costUsd, 0))}</td><td /></tr></tfoot>
      </table>
      <p className="mt-3 text-xs text-text-3">The Cart closer&apos;s model cost isn&apos;t logged yet, and time saved isn&apos;t measured yet.</p>
    </Panel>
  );
}

// ─── Team ─────────────────────────────────────────────────────────────

/** Under the agents' tiles: who hands work to whom, and the roles still to come. */
export function TeamMap({ colony }: { colony: Colony }) {
  const toCome = colony.roles.filter((r) => !r.born);
  return (
    <div className="mt-8 flex flex-col gap-4">
      <Panel title="Team map" sub="Agents grouped by how close their work is, in the order it flows. The Agents Leader manages all of them.">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {colony.groups.map((g) => (
            <section key={g.name} aria-label={g.name} className="flex flex-col gap-3 rounded-ctl bg-sunken p-3">
              <div><h3 className="text-sm font-semibold text-text">{g.name}</h3><p className="text-xs text-text-2">{g.flow}</p></div>
              <ol className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-2">{g.roles.map((r) => <li key={r.key}><MapRole role={r} /></li>)}</ol>
              {g.meets && <p className="mt-auto flex items-start gap-1.5 border-t border-line pt-2 text-xs text-text-2"><ArrowRight aria-hidden className="mt-0.5 h-3 w-3 shrink-0" />{g.meets}</p>}
            </section>
          ))}
        </div>
      </Panel>
      <Links colony={colony} />
      {toCome.length > 0 && (
        <Panel title={`Roles to come · ${toCome.length}`} sub="A role is built when its jobs prove out. Until then its automations run as they do today.">
          <ul className="flex flex-wrap gap-2">
            {toCome.map((r) => <li key={r.key}><Link href={`/agents/${r.key}`} className="flex min-h-10 items-center gap-2 rounded-ctl border border-line px-3 text-sm text-text hover:bg-sunken"><AgentFace agentKey={r.key} size={24} born={false} />{r.name}</Link></li>)}
          </ul>
        </Panel>
      )}
    </div>
  );
}

/** Who uses whose work, and which links still wait on the forecast proving itself. */
function Links({ colony }: { colony: Colony }) {
  const nameOf = (key: string) => colony.roles.find((r) => r.key === key)?.name ?? key;
  return (
    <Panel title="Who uses whose work" sub={`Links from the Forecaster switch on by themselves, outlet by outlet, once it has ${colony.trustDays} scored days, beats last week's same day and its ranges hold.`}>
      <ul className="divide-y divide-line">
        {colony.links.map((l) => {
          const on = l.outlets?.filter((o) => o.on).length ?? 0;
          return (
            <li key={`${l.from}/${l.to}`} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2.5 text-sm">
              <span className="flex shrink-0 items-center gap-1.5"><AgentFace agentKey={l.from} size={24} /><ArrowRight aria-hidden className="h-3.5 w-3.5 text-text-3" /><AgentFace agentKey={l.to} size={24} /></span>
              <span className="min-w-0 flex-1 basis-52">
                <span className="block font-medium text-text">{nameOf(l.from)} to {nameOf(l.to)}</span>
                <span className="block text-xs text-text-2">{l.what}</span>
                {l.outlets && (
                  <span className="mt-1 block text-xs text-text-3">
                    {l.outlets.length === 0 && "No forecast scored yet"}
                    {l.outlets.map((o) => <span key={o.name} className="block">{o.name}: {o.on ? "on" : `${Math.min(o.days, colony.trustDays)} of ${colony.trustDays} days`}, {o.missPct ?? "?"}% off (last week&apos;s day {o.lastWeekMissPct ?? "?"}%)</span>)}
                  </span>
                )}
              </span>
              {!l.outlets ? <Pill tone="ok">On</Pill> : on ? <Pill tone="ok">On at {on} of {l.outlets.length}</Pill> : <Pill tone="neutral">Proving itself</Pill>}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function MapRole({ role: r }: { role: ColonyRole }) {
  return (
    <Link href={`/agents/${r.key}`} className="flex flex-col items-center gap-1 rounded-ctl py-1.5 text-center text-xs hover:bg-surface">
      <AgentFace agentKey={r.key} size={40} born={r.born} />
      <span className={`font-medium ${r.born ? "text-text" : "text-text-2"}`}>{r.name}</span>
      {!r.born && <span className="text-text-3">to come</span>}
    </Link>
  );
}

// ─── Jobs ─────────────────────────────────────────────────────────────

function JobRow({ j, agent, from }: { j: ColonyJob; agent?: ColonyAgent; from?: string }) {
  return (
    <details className="group">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 py-2.5 hover:bg-sunken [&::-webkit-details-marker]:hidden">
        {agent && <AgentFace agentKey={agent.key} size={30} dim={!!agent.paused} />}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-text sm:truncate"><span className="mr-1.5 font-mono text-xs text-text-3">{j.job}</span>{j.name}</span>
          <span className="block text-xs text-text-3 sm:truncate">{[from, j.when, j.runs ? `${plural(j.runs, "run")}, ${plural(j.items, "item")} in 2 weeks` : "no runs in 2 weeks"].filter(Boolean).join(" · ")}{j.failed > 0 && <span className="text-danger-text"> · {j.failed} failed</span>}</span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <Ladder level={j.level} ceiling={j.ceiling} />
          {isReady(j) ? <Pill tone="ok">Ready for {j.next.to}</Pill> : <span className="text-xs text-text-3">{j.next.to ? `${metOf(j)} of ${j.next.steps.length} met for ${j.next.to}` : "At its top level"}</span>}
        </span>
        <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-text-3 transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 px-4 pb-4 pt-1 text-sm">
        {j.next.to && (
          <div>
            <p className="mb-1 text-xs font-medium text-text-2">To reach {j.next.to}</p>
            <ul className="space-y-1">
              {j.next.steps.map((s) => <li key={s.label} className="flex items-start gap-2 text-text">{s.done ? <Check aria-label="Met" className="mt-0.5 h-4 w-4 shrink-0 text-ok-text" /> : <Circle aria-label="Not yet" className="mt-0.5 h-4 w-4 shrink-0 text-text-3" />}{s.label}</li>)}
            </ul>
          </div>
        )}
        {j.accept && <p className="text-text-2"><span className="font-medium text-text">Measured by</span> {j.accept}</p>}
        {agent && <Link href={`/agents/${agent.key}`} className="inline-flex min-h-9 items-center gap-1 font-medium text-text-2 hover:text-text">Open {agent.name} <ArrowRight aria-hidden className="h-3.5 w-3.5" /></Link>}
      </div>
    </details>
  );
}

type Show = "all" | "acting" | "failed" | "top";

export function Jobs({ colony }: { colony: Colony }) {
  const [show, setShow] = useState<Show>("all");
  const rows = colony.agents.flatMap((agent) => agent.jobs.map((j) => ({ agent, j, share: metOf(j) / Math.max(1, j.next.steps.length) })))
    .sort((x, y) => levelNum(y.j.level) - levelNum(x.j.level) || y.share - x.share || x.agent.name.localeCompare(y.agent.name) || x.j.job.localeCompare(y.j.job));
  const sets: Record<Show, typeof rows> = { all: rows, acting: rows.filter((r) => levelNum(r.j.level) >= 2), failed: rows.filter((r) => r.j.failed > 0), top: rows.filter((r) => !r.j.next.to) };
  const nameOf = (key: string) => colony.roles.find((r) => r.key === key)?.name ?? key;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
        {([["all", "All"], ["acting", "At L2 or above"], ["failed", "Failed a run"], ["top", "At top level"]] as const).map(([k, l]) => (
          <button key={k} aria-pressed={show === k} onClick={() => setShow(k)} className={`min-h-9 rounded-full border px-3 text-xs ${show === k ? "border-text bg-raised font-semibold text-text" : "border-line bg-surface text-text-2 hover:bg-sunken"}`}>{l} · {sets[k].length}</button>
        ))}
      </div>
      <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
        {sets[show].map((r) => <JobRow key={`${r.agent.key}/${r.j.job}`} j={r.j} agent={r.agent} from={r.agent.name} />)}
        {sets[show].length === 0 && <p className="px-4 py-8 text-center text-sm text-text-2">{show === "failed" ? "No job failed a run in 2 weeks." : "No job here yet."}</p>}
      </div>
      <Panel title="Promotions and demotions" sub="The latest level change of each job">
        {colony.changes.length === 0
          ? <p className="text-sm text-text-2">None yet. Every job is still at the level it was born with.</p>
          : (
            <ul className="divide-y divide-line">
              {colony.changes.map((c) => {
                const down = /^(demoted|undone)/i.test(c.why);
                return (
                  <li key={`${c.agent}/${c.job}`} className="flex items-start gap-3 py-2.5">
                    {down ? <TrendingDown aria-label="Moved down" className="mt-0.5 h-4 w-4 shrink-0 text-danger-text" /> : <TrendingUp aria-label="Moved up" className="mt-0.5 h-4 w-4 shrink-0 text-ok-text" />}
                    <div className="min-w-0 flex-1 text-sm"><p className="text-text"><span className="font-medium">{nameOf(c.agent)} · {c.name}</span> now at {c.level}</p><p className="text-xs text-text-2">{c.why}</p></div>
                    <span className="shrink-0 text-xs text-text-3">{dayWords(c.since)}</span>
                  </li>
                );
              })}
            </ul>
          )}
      </Panel>
    </div>
  );
}

// ─── Performance ──────────────────────────────────────────────────────

export function Performance({ colony }: { colony: Colony }) {
  const days = [...new Set(colony.reviews.map((r) => r.ymd))].sort().reverse();
  const nameOf = (key: string) => colony.roles.find((r) => r.key === key)?.name ?? key;
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4">
        <AgentFace agentKey="agents-leader" size={40} />
        <div className="min-w-0 flex-1"><h2 className="font-semibold text-text">Reviewed every 2 weeks by the Agents Leader</h2><p className="text-sm text-text-2">One card for each agent, with each job&apos;s record and whether to promote or hold it.</p></div>
        <span className="flex items-center gap-1.5 text-sm text-text-2"><CalendarClock aria-hidden className="h-4 w-4" />Next {dayWords(colony.nextReview)}, {inDays(colony.nextReview)}</span>
      </section>
      {days.map((day) => (
        <section key={day}>
          <h2 className="mb-2 text-sm font-semibold text-text">Review of {dayWords(day)}</h2>
          <div className="grid items-start gap-3 lg:grid-cols-2">
            {colony.reviews.filter((r) => r.ymd === day).map((r) => (
              <article key={r.agent} className="rounded-card border border-line bg-surface p-4">
                <div className="flex items-center gap-3"><AgentFace agentKey={r.agent} size={34} /><div className="min-w-0 flex-1"><h3 className="font-semibold text-text">{nameOf(r.agent)}</h3><p className="text-xs text-text-2">{r.summary}</p></div><Pill tone={r.status.tone}>{r.status.words}</Pill></div>
                <ul className="mt-3 space-y-2 border-t border-line pt-3 text-sm">
                  {r.verdicts.map((v) => <li key={v.job}><p className="text-text"><span className="mr-1.5 font-mono text-xs text-text-3">{v.job}</span>{v.name} · {v.recommend === "promote" ? `promote to ${v.to}` : `hold at ${v.level}`}</p>{v.why.length > 0 && <p className="text-xs text-text-3">{v.why.join("; ")}</p>}</li>)}
                </ul>
                {r.waiting && <Link href="/agents?tab=waiting" className="mt-2 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-text-2 hover:text-text">Decide <ArrowRight aria-hidden className="h-3.5 w-3.5" /></Link>}
              </article>
            ))}
          </div>
        </section>
      ))}
      <section>
        <h2 className="text-sm font-semibold text-text">If it ran today</h2>
        <p className="mb-2 text-xs text-text-2">{days.length ? "Where each agent stands now." : `No review written yet. The first comes on ${dayWords(colony.nextReview)}.`}</p>
        <div className="grid items-start gap-3 lg:grid-cols-2">
          {colony.agents.map((a) => {
            const up = a.jobs.filter(isReady);
            return (
              <article key={a.key} className="overflow-hidden rounded-card border border-line bg-surface">
                <div className="flex items-center gap-3 p-4"><AgentFace agentKey={a.key} size={34} dim={!!a.paused} /><div className="min-w-0 flex-1"><Link href={`/agents/${a.key}`} className="font-semibold text-text hover:underline">{a.name}</Link><p className="text-xs text-text-2">{plural(a.runs, "run")}, {plural(a.items, "item")} in 2 weeks</p></div><Pill tone={up.length ? "ok" : "neutral"}>{up.length ? `Promote ${up.map((j) => j.job).join(", ")}` : "Hold"}</Pill></div>
                <div className="divide-y divide-line border-t border-line">{a.jobs.map((j) => <JobRow key={j.job} j={j} />)}</div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
