"use client";

// Chats: where the office opens on a phone (owner, 30 Dec 2026: "for mobile also
// follow gosame"). Every agent and every supplier chat in one list, as a
// messenger shows them: last message, its time, what is new. A row opens the
// chat over this tab. On a computer the Inbox and the rail do this job.
import { useState } from "react";
import Link from "next/link";
import { useFetch } from "@/lib/use-fetch";
import type { UserProfile } from "@/lib/nav";
import type { ChatRow } from "@/lib/chat-rows";
import { markSeen, useChats } from "@/components/chats";
import { AgentFace, SupplierFace } from "@/components/agent-face";
import { formatChatTime } from "@/lib/inbox/format";

const FILTERS: { key: string; test: (r: ChatRow) => boolean; none: string }[] = [
  { key: "All", test: () => true, none: "No chats yet." },
  { key: "Unread", test: (r) => r.unread > 0, none: "All read. A chat shows here when something new comes in." },
  { key: "Needs you", test: (r) => r.needs, none: "Nothing needs you right now." },
  { key: "Suppliers", test: (r) => r.kind === "supplier", none: "No supplier chats yet." },
];

export default function ChatsPage() {
  const { data: user } = useFetch<UserProfile>("/api/auth/me");
  const { rows, loading, failed } = useChats(user);
  const [filter, setFilter] = useState("All");
  const f = FILTERS.find((x) => x.key === filter)!;
  const shown = rows.filter(f.test);

  return (
    <div className="mx-auto max-w-2xl pb-6 md:px-8 md:pt-6">
      <h1 className="mb-3 hidden text-2xl font-semibold leading-[30px] text-text md:block">Chats</h1>
      <section aria-label="Your chats" className="bg-surface md:overflow-hidden md:rounded-card md:border md:border-line">
        <div role="group" aria-label="Which chats" className="scrollbar-none flex gap-2 overflow-x-auto px-4 pb-2.5 pt-2">
          {FILTERS.map((x) => {
            const n = x.key === "Unread" || x.key === "Needs you" ? rows.filter(x.test).length : 0;
            const on = x.key === filter;
            return (
              <button key={x.key} type="button" aria-pressed={on} onClick={() => setFilter(x.key)}
                className={"h-11 shrink-0 rounded-full border px-4 text-[15px] font-medium " + (on ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-raised text-text")}>
                {x.key}{n > 0 && <span className="ml-1.5 tabular-nums">{n}</span>}
              </button>
            );
          })}
        </div>
        {failed && <p className="mx-4 mb-2 rounded-ctl bg-warn-soft px-3 py-2 text-[13px] text-warn-text">Some chats could not be read just now, so this list may be short. It tries again in 2 minutes.</p>}
        {loading ? (
          <div aria-busy aria-label="Loading the chats">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex min-h-[76px] items-center gap-3 px-4">
                <span className="size-[52px] shrink-0 animate-pulse rounded-ctl bg-sunken" />
                <span className="flex flex-1 flex-col gap-2"><span className="h-3.5 w-2/5 animate-pulse rounded bg-sunken" /><span className="h-3 w-4/5 animate-pulse rounded bg-sunken" /></span>
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <p className="px-4 py-6 text-sm text-text-2">{f.none}</p>
        ) : (
          <ul>
            {shown.map((r) => (
              <li key={r.id}>
                <Link href={r.href} onClick={() => { if (r.kind === "supplier" && r.at) markSeen(r.id, r.at); }}
                  className="flex min-h-[76px] items-stretch gap-3 pl-4 text-text active:bg-sunken md:hover:bg-sunken/60">
                  <span className="flex items-center">{r.kind === "agent" ? <AgentFace agent={r.id} /> : <SupplierFace />}</span>
                  <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 border-b border-line py-3 pr-4">
                    <span className="flex items-baseline gap-2">
                      <span className={"min-w-0 flex-1 truncate text-base " + (r.unread ? "font-semibold" : "font-medium")}>{r.name}</span>
                      {r.at && <span className={"shrink-0 text-[13px] tabular-nums " + (r.unread ? "font-semibold text-brand-text" : "text-text-3")}>{formatChatTime(r.at)}</span>}
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[15px] text-text-2">{r.text}</span>
                      {r.unread > 0 && <span className="min-w-[22px] shrink-0 rounded-full bg-brand px-1.5 text-center text-xs font-semibold leading-[22px] text-on-brand">{r.unread}<span className="sr-only"> new</span></span>}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
