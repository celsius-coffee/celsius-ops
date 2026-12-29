"use client";

// One agent's chat: what it has waiting on this person, each decided here when
// the agent made the card itself, else on the page where that is decided today
// (payroll and payments keep their own checks). "Show work" opens its pages.
import { useEffect } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { roleByKey } from "@celsius/agents/src/roles";
import { useFetch } from "@/lib/use-fetch";
import { canAccess, locate, type UserProfile } from "@/lib/nav";
import { sortInbox } from "@/lib/inbox/types";
import { chatOf } from "@/lib/inbox/chat-of";
import { formatInboxAmount } from "@/lib/inbox/format";
import { useInbox } from "@/lib/use-inbox";
import { markSeen } from "@/components/chats";
import { AgentFace } from "@/components/agent-face";
import { ProposalsPanel } from "../../agents/proposals-panel";

/** The page where each agent's work is seen. */
const WORK: Record<string, string> = {
  buyer: "/inventory/orders", "stock-controller": "/inventory/stock-count", roster: "/hr/roster", talent: "/hr/employees",
  controller: "/finance/recon", payables: "/inventory/invoices", reputation: "/reviews", growth: "/loyalty/engage",
  "cart-closer": "/ops/cart-inbox", analyst: "/sales/dashboard", forecaster: "/sales/dashboard",
  "kitchen-planner": "/inventory/prep-recipes", "floor-planner": "/pickup/orders", "ops-coach": "/ops/schedules",
};

export default function AgentChatPage() {
  const { agent } = useParams<{ agent: string }>();
  const { data: user } = useFetch<UserProfile>("/api/auth/me");
  const { data: inbox, isLoading } = useInbox();
  const role = roleByKey(agent);
  const mine = sortInbox((inbox?.items ?? []).filter((i) => chatOf(i) === agent));
  const ids = mine.map((i) => i.id).join("\n");
  useEffect(() => { if (inbox) markSeen(agent, ids ? ids.split("\n") : []); }, [agent, inbox, ids]);

  if (!role) return <p className="px-4 py-10 text-sm text-text-2">There is no agent here. <Link className="underline" href="/chats">Back to Chats</Link></p>;
  // Its own cards have their buttons (owners and admins decide them); the rest open where they are decided.
  const decides = canAccess(user, "settings:system");
  const own = mine.filter((i) => i.source === "agent-proposals");
  const others = decides ? mine.filter((i) => i.source !== "agent-proposals") : mine;
  const work = WORK[agent];
  const item = work ? locate(work, user)?.page?.tabs.some((t) => canAccess(user, t.moduleKey)) : false;

  return (
    <div className="mx-auto max-w-2xl px-4 pb-10 pt-2 md:px-8 md:pt-6">
      <div className="flex items-center gap-3 border-b border-line pb-3">
        <AgentFace agent={agent} size={44} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-semibold text-text max-md:sr-only">{role.name}</h1>
          <p className="line-clamp-2 text-[13px] text-text-2">{role.does}</p>
        </div>
        {item && <Link href={work} className="flex h-11 shrink-0 items-center rounded-ctl border border-line-2 bg-raised px-3 text-sm font-medium text-text">Show work</Link>}
      </div>

      {isLoading ? (
        <p className="py-10 text-center text-sm text-text-3">Loading…</p>
      ) : (
        <div className="space-y-2.5 pt-4">
          <p className="w-fit max-w-[85%] rounded-2xl bg-sunken px-3.5 py-2.5 text-[15px] text-text">
            {mine.length === 0 ? "Nothing needs you right now." : mine.length === 1 ? "This waits for you." : `These ${mine.length} wait for you.`}
          </p>
          {decides && own.length > 0 && <ProposalsPanel agent={agent} />}
          {others.map((i) => (
            <div key={i.id} className={"rounded-card border bg-surface px-4 py-3 " + (i.when === "now" ? "border-danger-text/50" : "border-line")}>
              <div className="flex items-start gap-3">
                <p className="min-w-0 flex-1 text-[15px] font-semibold text-text">{i.title}</p>
                {i.amountRM != null && <span className="shrink-0 text-sm font-semibold tabular-nums text-text">{formatInboxAmount(i.amountRM)}</span>}
              </div>
              <p className="mt-0.5 text-[13px] text-text-3">{i.from}</p>
              {i.why?.slice(0, 3).map((w, n) => <p key={n} className="mt-1 text-sm text-text-2">{w}</p>)}
              <Link href={i.href} className="mt-3 flex h-11 items-center justify-center gap-1.5 rounded-ctl bg-ink px-4 text-sm font-medium text-on-ink md:w-fit">
                {i.hrefLabel} <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
