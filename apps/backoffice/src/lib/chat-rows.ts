// The phone's Chats as rows (owner, 30 Dec 2026, as Gosamē's): each agent with
// what it has waiting on this person, mixed with the suppliers' WhatsApp chats,
// newest first. Pure; components/chats.tsx reads the data and draws them.
import { ROLES } from "@celsius/agents/src/roles";
import type { InboxItem } from "@/lib/inbox/types";
import { chatOf } from "@/lib/inbox/chat-of";

export type SupplierThread = {
  key: string; name: string; preview: string; lastAt: string | null;
  needsAttention: boolean; awaitingReply: boolean; registered: boolean; hasMessages: boolean;
};
/** What this person has opened: the item ids seen per agent, the time per supplier chat. */
export type Seen = Record<string, string[] | string>;
export type ChatRow = {
  id: string; href: string; name: string; kind: "agent" | "supplier";
  /** its last message */
  text: string; at: string | null;
  /** came since the person last opened it */
  unread: number;
  /** something waits on the person */
  needs: boolean;
};

/** Only a time that has passed can order a chat: an item's `at` can be the day it is due. */
const past = (at: string | undefined, now: number): string | null => (at && Date.parse(at) <= now ? at : null);

export function chatRows({ items, threads, seen, everyAgent, now }: {
  items: InboxItem[]; threads: SupplierThread[]; seen: Seen; everyAgent: boolean; now: number;
}): ChatRow[] {
  const by = new Map<string, InboxItem[]>();
  for (const i of items) by.set(chatOf(i), [...(by.get(chatOf(i)) ?? []), i]);

  const agents: ChatRow[] = ROLES.filter((r) => by.has(r.key) || (everyAgent && r.birth)).map((r) => {
    const mine = by.get(r.key) ?? [];
    const latest = [...mine].sort((a, b) => (past(b.at, now) ?? "").localeCompare(past(a.at, now) ?? ""))[0];
    const read = new Set(Array.isArray(seen[r.key]) ? seen[r.key] : []);
    return {
      id: r.key, href: `/chats/${r.key}`, name: r.name, kind: "agent",
      text: latest?.title ?? "Nothing needs you", at: latest ? past(latest.at, now) : null,
      unread: mine.filter((i) => !read.has(i.id)).length, needs: mine.length > 0,
    };
  });
  const suppliers: ChatRow[] = threads.filter((t) => t.hasMessages && t.registered).map((t) => {
    const at = seen[`sup:${t.key}`];
    return {
      id: `sup:${t.key}`, href: `/inventory/supplier-chats?key=${encodeURIComponent(t.key)}`, name: t.name, kind: "supplier",
      text: t.preview, at: t.lastAt,
      unread: t.awaitingReply && !(typeof at === "string" && t.lastAt && at >= t.lastAt) ? 1 : 0,
      needs: t.awaitingReply || t.needsAttention,
    };
  });
  // Newest first; an agent with something waiting but no time sits above the quiet ones.
  return [...agents, ...suppliers].sort(
    (a, b) => (b.at ?? "").localeCompare(a.at ?? "") || Number(b.needs) - Number(a.needs) || a.name.localeCompare(b.name),
  );
}
