// The coffee cart chats the closer learns from and is measured on
// (docs/agents/cart-closer/birth-kit.md § 4). Read only. Test chats never
// count: the owners' and admins' own numbers, and any thread marked by /test.
import type { PrismaClient } from "@prisma/client";
import type { LessonSource } from "./lessons";

export type ChatLine = { who: "customer" | "agent" | "team"; text: string; at: string };
export type CartChat = {
  id: string; name: string | null; startedAt: string;
  lines: ChatLine[];
  quoted: boolean; terms: boolean;
  /** the booking that was paid (deposit or in full), if any */
  paid: { id: string; at: string; paidRm: number; totalRm: number } | null;
  needsPerson: boolean;
};

const HOUR = 3_600_000;
// a person who hides their number is stored by WhatsApp user ID ("MY.156..."), kept whole
const tail = (p: string | null | undefined) => (p ?? "").includes(".") ? p! : (p ?? "").replace(/\D/g, "").slice(-9);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Real cart enquiries started or active since `since`, with what was said. */
export async function loadCartChats(db: PrismaClient, since: Date, by: "started" | "active"): Promise<CartChat[]> {
  const [threads, staff] = await Promise.all([
    db.cartBookingThread.findMany({
      where: by === "started" ? { createdAt: { gte: since } } : { lastInboundAt: { gte: since } },
      orderBy: { createdAt: "asc" }, take: 500,
      include: { bookings: { where: { amountPaidRm: { gt: 0 }, paidAt: { not: null } }, orderBy: { paidAt: "desc" }, take: 1 } },
    }),
    db.user.findMany({ where: { role: { in: ["OWNER", "ADMIN"] }, phone: { not: null } }, select: { phone: true } }),
  ]);
  const ours = new Set(staff.map((u) => tail(u.phone)).filter((t) => t.length >= 8));
  const real = threads.filter((t) => {
    const c = obj(t.collected);
    return c.firstReplySent === true && !("testMode" in c) && t.customerName !== "TEST" && !ours.has(tail(t.phone));
  });
  if (!real.length) return [];
  const from = real.reduce((m, t) => (t.createdAt < m ? t.createdAt : m), real[0].createdAt);
  // the first message is stored just before its thread is made
  const rows = await db.whatsAppMessage.findMany({
    where: { timestamp: { gte: new Date(from.getTime() - HOUR) }, OR: real.flatMap((t) => [{ fromNumber: { endsWith: tail(t.phone) } }, { toNumber: { endsWith: tail(t.phone) } }]) },
    orderBy: { timestamp: "asc" }, take: 20_000,
    select: { direction: true, fromNumber: true, toNumber: true, body: true, type: true, raw: true, timestamp: true, status: true },
  });
  const byTail = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = tail(r.direction === "inbound" ? r.fromNumber : r.toNumber);
    (byTail.get(k) ?? byTail.set(k, []).get(k)!).push(r);
  }
  return real.map((t) => {
    const c = obj(t.collected);
    const lines: ChatLine[] = (byTail.get(tail(t.phone)) ?? []).flatMap((m): ChatLine[] => {
      const raw = obj(m.raw);
      const text = m.body ?? `[${m.type}]`, at = m.timestamp.toISOString();
      if (m.direction === "inbound") return [{ who: "customer", text, at }];
      if (m.status === "failed") return [];
      if (raw.human === true) return [{ who: "team", text, at }];
      return typeof raw.agent === "string" && raw.agent.startsWith("cart-closing") ? [{ who: "agent", text, at }] : [];
    });
    const b = t.bookings[0];
    return {
      id: t.id, name: t.customerName, startedAt: t.createdAt.toISOString(), lines,
      quoted: c.quoteSent === true || !!b,
      // a fresh quotation clears the flag, so the message itself counts too
      terms: c.termsSent === true || !!b || lines.some((l) => l.who === "agent" && l.text.startsWith("Terms & Conditions")),
      paid: b ? { id: b.id, at: b.paidAt!.toISOString(), paidRm: Number(b.amountPaidRm), totalRm: Number(b.totalRm ?? 0) } : null,
      needsPerson: !!c.needsHuman,
    };
  });
}

export type LearnEvent = { key: string; source: LessonSource; chat: CartChat };
/** quiet this long after our last message: stalled */
export const STALL_HOURS = 6;
/** a person's reply is read once they have finished typing */
export const PERSON_MINUTES = 20;
const FRESH_DAYS = 7;

/** What just happened in these chats that is worth learning from, newest first. Pure. */
export function learnEvents(chats: CartChat[], seen: Record<string, string>, now: Date): LearnEvent[] {
  const out: (LearnEvent & { at: string })[] = [];
  const ago = (iso: string) => now.getTime() - Date.parse(iso);
  for (const chat of chats) {
    const add = (source: LessonSource, mark: string, at: string) => {
      const key = `${source}:${chat.id}:${mark}`;
      if (!seen[key] && ago(at) <= FRESH_DAYS * 24 * HOUR) out.push({ key, source, chat, at });
    };
    const team = chat.lines.filter((l) => l.who === "team").at(-1);
    if (team && ago(team.at) >= PERSON_MINUTES * 60_000) add("person", team.at, team.at);
    if (chat.paid) { add("closed", chat.paid.id, chat.paid.at); continue; }
    const last = chat.lines.at(-1);
    const heard = chat.lines.filter((l) => l.who === "customer");
    // a lone "hi" says nothing about how we talk
    if (last && last.who === "agent" && heard.length >= 2 && !chat.needsPerson && ago(last.at) >= STALL_HOURS * HOUR) add("stalled", heard.at(-1)!.at, last.at);
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
