// B8: the Buyer reads each supplier's whole WhatsApp conversation, keeps where
// it stands, and drafts a reply when the supplier waits on us.
//
// The model only reads and drafts (Office calls it, lib/agents/supplier-reader.ts).
// Code decides what counts: every claim must point at a real message, and a
// draft that promises money, sets a quantity or agrees to a change is held.
// Nothing is sent from here: a person presses Send on the card.
import type { PrismaClient } from "@prisma/client";
import { cleanText } from "../core/checks";
import type { Proposal } from "../core/proposal";
import { mytDay } from "../core/time";
import { quoteOf, type GroupMessage } from "./group-chat";

export type ChatLine = GroupMessage & { id: string; kind: string };
export type ReaderOrder = {
  orderNumber: string; outlet: string; status: string; approved: boolean; sentToSupplier: boolean;
  deliveryDate: string | null; items: string[];
};
export type SupplierThread = {
  supplierId: string; supplier: string; group: string;
  /** oldest first; everything read for the profile, the recent part for the state */
  chat: ChatLine[];
  orders: ReaderOrder[];
  profile: SupplierProfile | null;
};

/** How this supplier works, learned from the whole history. */
export type SupplierProfile = {
  contacts: string[]; language: "English" | "Malay" | "Mixed";
  ordering: string; cutOff: string; delivery: string; confirms: string; watchFor: string[];
  learnedAt: string;
  /** messages it was learned from */
  from: number;
};

export const ORDER_STATES = ["asked", "confirmed", "changed", "on_the_way", "delivered", "problem"] as const;
export type OrderState = (typeof ORDER_STATES)[number];
export type OrderReading = { orderNumber: string; state: OrderState; said: string; messageId: string; at: string; newDate: string | null };
/** An order our side typed in the group that Office has no purchase order for. */
export type OutsideOrder = { outlet: string; items: string; messageId: string; at: string };
export type SupplierReading = {
  supplierId: string; supplier: string; group: string;
  /** the newest message read */
  lastId: string; readTo: string;
  summary: string; waitingOn: "us" | "supplier" | "nobody";
  question: { text: string; messageId: string } | null;
  orders: OrderReading[]; outside: OutsideOrder[];
  contact: string | null; reply: string | null;
  profile: SupplierProfile | null;
};

/** What the model hands back: messages by their number in the list it was shown. */
export type ReaderAnswer = {
  summary: string; waitingOn: "us" | "supplier" | "nobody"; contact: string;
  question: { message: number; text: string } | null;
  orders: { orderNumber: string; state: string; message: number; newDate: string }[];
  outside: { outlet: string; items: string; message: number }[];
  reply: string;
};
export type ReadThread = (t: SupplierThread, now: Date) => Promise<{ shown: ChatLine[]; answer: ReaderAnswer; profile: SupplierProfile | null }>;

const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const line = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** The answer, kept only where it points at a message that was really there and says the right side. Pure. */
export function checkReading(t: SupplierThread, shown: ChatLine[], a: ReaderAnswer, profile: SupplierProfile | null): SupplierReading {
  const at = (n: unknown) => (Number.isInteger(n) ? shown[(n as number) - 1] : undefined);
  const known = new Set(t.orders.map((o) => o.orderNumber));
  const last = shown[shown.length - 1];
  const q = at(a.question?.message);
  const question = q && !q.ours ? { text: line(a.question!.text, 240), messageId: q.id } : null;
  const senders = [...new Set(shown.filter((m) => !m.ours && m.sender).map((m) => m.sender!))];
  const contact = line(a.contact, 40);
  return {
    supplierId: t.supplierId, supplier: t.supplier, group: t.group, lastId: last.id, readTo: last.at,
    summary: line(a.summary, 400),
    // "us" stands only on a question the supplier really asked
    waitingOn: a.waitingOn === "us" && !question ? "nobody" : a.waitingOn,
    question,
    orders: a.orders.flatMap((o) => {
      const m = at(o.message);
      const state = ORDER_STATES.find((s) => s === o.state);
      // only the supplier can confirm, change or deliver; "asked" is ours
      if (!m || !state || !known.has(o.orderNumber) || m.ours !== (state === "asked")) return [];
      return [{ orderNumber: o.orderNumber, state, said: quoteOf(m), messageId: m.id, at: m.at, newDate: isDay(o.newDate) ? o.newDate : null }];
    }),
    outside: a.outside.flatMap((o) => {
      const m = at(o.message);
      return m?.ours ? [{ outlet: line(o.outlet, 60), items: line(o.items, 300), messageId: m.id, at: m.at }] : [];
    }),
    contact: contact && senders.some((s) => s.toLowerCase().includes(contact.toLowerCase())) ? contact : null,
    reply: typeof a.reply === "string" && a.reply.trim() ? a.reply.replace(/[ \t]+\n/g, "\n").trim() : null,
    profile,
  };
}

const SLANG = /\b(bang|abang|boss?|bosku|bro|sis|tq|tqvm|thx|pls|plz|ok(?:ay)? ?(?:la|lah|je)|lah|ya+|haha\w*|noted ya)\b/i;
const EMOJI = /\p{Extended_Pictographic}/u;
const QTY = /\b\d+(?:[.,]\d+)?\s*(?:x|×|ctns?|cartons?|karton|box(?:es)?|kotak|kg|kilo|g|pcs?|pieces?|pkts?|packets?|packs?|pek|btls?|bottles?|botol|trays?|units?|loaf|loaves|cakes?|biji)\b/i;

/** Why a message may not go to a supplier as it stands. Empty = fine. Pure. */
export function messageIssues(text: string, t: { orderNumbers: string[] }): string[] {
  const out: string[] = [];
  if (!text.trim()) return ["the message is empty"];
  if (text.length > 700) out.push("the message is too long for a chat");
  if (EMOJI.test(text)) out.push("the message has an emoji");
  const slang = SLANG.exec(text);
  if (slang) out.push(`"${slang[0]}" is not how we write to suppliers`);
  if (/https?:|www\.|wa\.me|\b0\d{1,2}[- ]?\d{3,4}[- ]?\d{3,4}\b|\+?60\d{8,}/i.test(text)) out.push("the message has a link or a phone number");
  if (/\bRM\s?\d|\b\d+\.\d{2}\b/i.test(text)) out.push("the message names an amount of money");
  if (/\b(?:we|i|have|has|will|saya|telah|sudah|akan|dah)\b[^.?!\n]{0,40}\b(?:paid|pay|transfer(?:red)?|bayar|dibayar|bank in)\b/i.test(text)) out.push("the message makes a promise or claim about payment");
  // it goes out in Tito's name: no claim about who or what is writing, or about a call or visit
  if (/\b(?:bot|robot|AI|real person|human|manusia)\b/i.test(text) || /\b(?:i|we|saya|kami)\b[^.?!\n]{0,15}\b(?:called|spoke|visited|met|telefon|jumpa)\b/i.test(text)) out.push("the message says something only Tito can say");
  // an order, or a change to one, goes out as an approved PO, never in a reply
  if (QTY.test(text)) out.push("the message sets a quantity: orders go out as an approved PO");
  if (/\b(?:(?:we|i) (?:agree|accept|confirm)|please (?:cancel|proceed|go ahead)|sila (?:teruskan|batalkan)|(?:kami|saya) (?:setuju|terima))\b/i.test(text)) out.push("the message agrees to something a person must decide");
  for (const m of text.match(/\b[A-Z]{2}-[A-Z0-9]{2,6}-\d{3,6}\b/g) ?? []) if (!t.orderNumbers.includes(m)) out.push(`${m} is not one of this supplier's open orders`);
  return out;
}

export type ReplyPayload = { supplierId: string; group: string; text: string; lastId: string; readTo: string; orderIds: string[]; orderNumbers: string[] };

const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuala_Lumpur", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));

/** One card per supplier waiting on us: what they asked, and a reply to approve. */
export function replyProposal(r: SupplierReading, orderNumbers: string[], chat: ChatLine[], now: Date): Proposal | null {
  if (r.waitingOn !== "us" || !r.question || !r.reply) return null;
  const asked = chat.find((m) => m.id === r.question!.messageId);
  if (!asked) return null;
  const payload: ReplyPayload = { supplierId: r.supplierId, group: r.group, text: r.reply, lastId: r.lastId, readTo: r.readTo, orderIds: [], orderNumbers };
  return {
    key: `buyer:reply:${r.supplierId}:${r.question.messageId}`, agent: "buyer", job: "B8", outletId: null, level: "L1",
    title: r.supplier, label: "Reply to supplier", summary: r.question.text, attention: "warn",
    facts: [r.reply, `${asked.sender ?? r.supplier}, ${when(asked.at)}: "${quoteOf(asked, 200)}"`, r.summary],
    factsShown: 2, decider: "an owner or admin",
    actions: [
      { key: "send", label: "Send to group", primary: true, sends: r.supplier, ask: `Send this to "${r.group}" from 019-785 1512?\n\n${r.reply}` },
      { key: "skip", label: "Don't send" },
    ],
    // an answer to yesterday's question helps nobody
    expiresAt: new Date(now.getTime() + 24 * 3_600_000).toISOString(), payload, ref: { kind: "supplier", id: r.supplierId },
  };
}

export function verifyReply(p: Proposal): string[] {
  const d = p.payload as Partial<ReplyPayload> | undefined;
  if (!d?.supplierId || !d.group || !d.text || !d.lastId) return ["the card has no supplier, group or message"];
  const out = [...cleanText(p), ...messageIssues(d.text, { orderNumbers: d.orderNumbers ?? [] })];
  if (!p.facts.includes(d.text)) out.push("the card doesn't show the message it would send");
  return out;
}

/** One card a day: what the groups say that Office doesn't know yet. Nothing to say, no card. */
export function chatsProposal(readings: SupplierReading[], now: Date): Proposal | null {
  const today = mytDay(now);
  const recent = (iso: string) => now.getTime() - Date.parse(iso) < 48 * 3_600_000;
  const facts = [
    ...readings.flatMap((r) => r.orders.filter((o) => recent(o.at) && (o.state === "problem" || o.state === "changed"))
      .map((o) => `${r.supplier} on ${o.orderNumber}: "${o.said}"`)),
    ...readings.flatMap((r) => r.outside.filter((o) => recent(o.at))
      .map((o) => `Ordered from ${r.supplier} in the group, no purchase order in Office: ${o.outlet}, ${o.items}`)),
    // no draft: they want a call, or asked who is writing
    ...readings.filter((r) => r.waitingOn === "us" && r.question && !r.reply && recent(r.readTo))
      .map((r) => `${r.supplier} needs an answer from a person: ${r.question!.text}`),
  ];
  if (!facts.length) return null;
  return {
    key: `buyer:chats:${today}`, agent: "buyer", job: "B8", outletId: null, level: "L1",
    title: "From the supplier groups", label: "Group news",
    summary: `${facts.length} ${facts.length === 1 ? "thing" : "things"} said in the groups that Office doesn't show`,
    attention: "info", facts, factsShown: 6, decider: "the purchasing person",
    actions: [{ key: "handled", label: "Seen", primary: true }],
    expiresAt: new Date(`${today}T23:59:59+08:00`).toISOString(), payload: { today, count: facts.length },
  };
}

// ─── Kept readings: one AppConfig row per supplier ──────────────────────────
const KEY = "buyer:reading:";

export async function loadReadings(db: Pick<PrismaClient, "appConfig">): Promise<Map<string, SupplierReading>> {
  const rows = await db.appConfig.findMany({ where: { key: { startsWith: KEY } } });
  return new Map(rows.map((r) => [r.key.slice(KEY.length), r.value as unknown as SupplierReading]));
}

export async function saveReading(db: Pick<PrismaClient, "appConfig">, r: SupplierReading): Promise<void> {
  const value = JSON.parse(JSON.stringify(r));
  await db.appConfig.upsert({ where: { key: KEY + r.supplierId }, update: { value }, create: { key: KEY + r.supplierId, value } });
}

const ACTIVE = ["DRAFT", "PENDING_APPROVAL", "APPROVED", "SENT", "CONFIRMED", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED"] as const;
const APPROVED = new Set<string>(["APPROVED", "SENT", "CONFIRMED", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED"]);

/** Every linked supplier whose group said something since it was last read, with its whole conversation. */
export async function loadThreads(db: PrismaClient, ours: Set<string>, readings: Map<string, SupplierReading>, now: Date): Promise<SupplierThread[]> {
  const suppliers = await db.supplier.findMany({ where: { waGroupJid: { not: null }, status: "ACTIVE" }, select: { id: true, name: true, waGroupName: true } });
  const newest = new Map((await db.supplierGroupMessage.groupBy({ by: ["supplierId"], _max: { sentAt: true } })).map((r) => [r.supplierId, r._max.sentAt]));
  const out: SupplierThread[] = [];
  for (const s of suppliers) {
    const last = newest.get(s.id);
    const before = readings.get(s.id);
    if (!last || (before && last.getTime() <= Date.parse(before.readTo))) continue;
    const [rows, orders] = await Promise.all([
      db.supplierGroupMessage.findMany({ where: { supplierId: s.id }, orderBy: [{ sentAt: "asc" }, { id: "asc" }] }),
      db.order.findMany({
        where: { supplierId: s.id, orderType: "PURCHASE_ORDER", status: { in: [...ACTIVE] }, createdAt: { gte: new Date(now.getTime() - 45 * 86_400_000) } },
        select: {
          orderNumber: true, status: true, sentAt: true, deliveryDate: true, outlet: { select: { name: true } },
          items: { select: { quantity: true, product: { select: { name: true } }, productPackage: { select: { packageLabel: true } } } },
        },
        orderBy: { createdAt: "asc" },
      }),
    ]);
    out.push({
      supplierId: s.id, supplier: s.name, group: s.waGroupName ?? s.name, profile: before?.profile ?? null,
      chat: rows.map((m) => ({
        id: m.id, at: m.sentAt.toISOString(), ours: m.fromUs || (!!m.senderId && ours.has(m.senderId)), sender: m.sender, kind: m.type,
        text: [m.body, m.fileName].filter(Boolean).join(" ") || `(${m.type === "image" ? "a photo" : m.type === "document" ? "a file" : "a voice note, sticker or call"})`,
      })),
      orders: orders.map((o) => ({
        orderNumber: o.orderNumber, outlet: o.outlet.name, status: o.status, approved: APPROVED.has(o.status),
        sentToSupplier: !!o.sentAt || ["SENT", "CONFIRMED", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED"].includes(o.status),
        deliveryDate: o.deliveryDate ? mytDay(o.deliveryDate) : null,
        items: o.items.map((i) => `${i.product.name}, ${Number(i.quantity)} × ${i.productPackage?.packageLabel ?? "unit"}`),
      })),
    });
  }
  return out;
}
