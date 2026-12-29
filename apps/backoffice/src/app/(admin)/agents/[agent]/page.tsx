"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, ArrowLeft, ExternalLink } from "lucide-react";
import { CartLessons } from "../cart-lessons";
import { AgentFace } from "../agent-face";
import { ProposalsPanel } from "../proposals-panel";
import { LEVEL_WORDS, LevelChip, RunStatus, useTeam, whenMyt } from "../team";

// One agent's own page (Gosamē's agent page, written for Celsius on 23 Dec
// 2026): the header says who it is, its level and what waits on you from it;
// Overview holds its waiting cards, decided here as on /agents › Waiting on
// you, and its jobs with when each runs and how its last run went; About is
// the agent itself: what it does, how it is measured, what it may never do
// and its birth kit.

const REPO = "https://github.com/celsius-coffee/celsius-ops/blob/main/";
const TABS = [["overview", "Overview"], ["jobs", "Jobs"], ["about", "About"]] as const;
type Tab = (typeof TABS)[number][0];

export default function AgentPage() {
  const { agent: key } = useParams<{ agent: string }>();
  const { team, error } = useTeam();
  const [tab, setTab] = useState<Tab>("overview");
  const a = team?.agents.find((x) => x.key === key);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6">
      <Link href="/agents?tab=team" className="mb-3 inline-flex min-h-9 items-center gap-1.5 text-sm text-text-2 hover:text-text">
        <ArrowLeft className="h-4 w-4" /> Agents colony
      </Link>
      {error && <div className="flex items-center gap-2 rounded-card bg-danger-soft px-4 py-3 text-sm text-danger-text"><AlertTriangle className="h-4 w-4" /> {error}</div>}
      {!team && !error && <div className="py-12 text-center text-sm text-text-3">Loading…</div>}
      {team && !a && <div className="py-12 text-center text-sm text-text-2">There is no agent called “{key}”.</div>}
      {a && (
        <>
          <header className="mb-4">
            <div className="flex flex-wrap items-center gap-2">
              <AgentFace agentKey={a.key} size={36} born={!!a.born} />
              <h1 className="text-xl font-semibold text-text">{a.name}</h1>
              <LevelChip level={a.born?.level ?? null} />
            </div>
            <p className="mt-1 text-sm text-text-2">{a.does}</p>
            <p className="mt-1 text-xs text-text-3">
              {a.areaLabel}
              {a.born ? ` · working since ${bornDay(a.born.on)}` : " · not born yet"}
              {a.lastAt ? ` · last worked ${whenMyt(a.lastAt)}` : ""}
              {a.waiting > 0 ? ` · ${a.waiting} waiting on you` : ""}
            </p>
          </header>

          <div className="mb-5 flex gap-6 border-b border-line">
            {TABS.map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)}
                className={`-mb-px min-h-10 border-b-2 text-sm transition-colors ${tab === k ? "border-text font-semibold text-text" : "border-transparent text-text-2 hover:text-text"}`}>
                {l}
              </button>
            ))}
          </div>

          {tab === "overview" && (
            <div className="space-y-6">
              <section>
                <h2 className="mb-2 text-sm font-semibold text-text">Waiting on you</h2>
                <ProposalsPanel agent={a.key} />
              </section>
              {a.key === "cart-closer" && <CartLessons />}
              <section>
                <h2 className="mb-2 text-sm font-semibold text-text">This week</h2>
                <p className="text-sm text-text-2">
                  {a.week.runs === 0 ? "No runs in the last 7 days." : `${a.week.runs} run${a.week.runs === 1 ? "" : "s"} in the last 7 days`}
                  {a.week.held > 0 ? `, ${a.week.held} held by its checks` : ""}
                  {a.week.failed > 0 ? <span className="text-danger-text">, {a.week.failed} failed</span> : ""}
                  {a.week.runs > 0 ? "." : ""}
                </p>
              </section>
            </div>
          )}

          {tab === "jobs" && (
            <div className="overflow-hidden rounded-card border border-line bg-surface">
              {a.jobs.length === 0 && <p className="px-4 py-6 text-sm text-text-2">No jobs written yet. They come with its birth kit.</p>}
              {a.jobs.map((j) => (
                <div key={j.id} className={`border-b border-line px-4 py-3 last:border-b-0 ${j.runs ? "" : "opacity-70"}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-text"><span className="mr-1.5 text-text-3">{j.id}</span>{j.name}</span>
                    <RunStatus job={j} />
                  </div>
                  <p className="mt-0.5 text-xs text-text-3">
                    {j.when || "No set time"}{j.level ? ` · ${j.level}, ${LEVEL_WORDS[j.level]?.toLowerCase()}` : ""} · can reach {j.ceiling}
                  </p>
                  {j.accept && <p className="mt-1 text-sm text-text-2">Measured by: {j.accept}</p>}
                  {j.last?.note && <p className="mt-1 text-xs text-text-3">Last run: {j.last.note}</p>}
                </div>
              ))}
            </div>
          )}

          {tab === "about" && (
            <div className="space-y-5 text-sm">
              <section>
                <h2 className="mb-1 font-semibold text-text">What it does</h2>
                <p className="text-text-2">{a.does}</p>
              </section>
              <section>
                <h2 className="mb-1 font-semibold text-text">How it is measured</h2>
                <p className="text-text-2">{a.measuredBy}</p>
              </section>
              <section>
                <h2 className="mb-1 font-semibold text-text">What it never does on its own</h2>
                <ul className="list-disc space-y-0.5 pl-5 text-text-2">{a.limits.map((l, i) => <li key={i}>{l}</li>)}</ul>
              </section>
              <section>
                <h2 className="mb-1 font-semibold text-text">Its level</h2>
                <p className="text-text-2">
                  {a.born
                    ? `${a.born.level}: ${LEVEL_WORDS[a.born.level]?.toLowerCase()}. Each job moves up on its own record: the Agents Leader promotes a job once its written conditions hold, with Undo.`
                    : "Not born yet. Its automations keep running as they do today until its birth kit is written."}
                </p>
              </section>
              {a.born && (
                <section>
                  <h2 className="mb-1 font-semibold text-text">Birth kit</h2>
                  <a href={REPO + a.born.kit} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-text underline underline-offset-2">
                    {a.born.kit} <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function bornDay(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
