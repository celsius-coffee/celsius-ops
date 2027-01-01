// B6: the message to a supplier's group about orders that are late, written
// ready to send. The Buyer never sends: a person presses Send on the card, and
// only then does it wait for the phone with 019-785 1512 (SupplierOutbox).
import type { PrismaClient } from "@prisma/client";
import type { Proposal } from "../core/proposal";
import { recordDecision } from "../core/store";
import { cleanText } from "../core/checks";
import { mytDay } from "../core/time";
import { verifyReply, type ReplyPayload } from "./read-chats";
import { postedIn, supplierWord } from "./group-chat";
import { chaseLists, type OpenOrder } from "./watch";

const dayWords = (ymd: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${ymd}T00:00:00Z`));

/** Late orders worth asking the supplier about: sent to them, not billed yet, not answered in the group, not asked already. */
export function ordersToAsk(orders: OpenOrder[], today: string): OpenOrder[] {
  return chaseLists(orders, today).recent.filter((o) => {
    if (!o.supplierId || !o.group || o.billed || o.asked) return false;
    const c = { ...o, createdAt: o.createdAt ?? "" };
    const chat = o.chat ?? [];
    const r = o.reading;
    // they gave a later day that has not passed, or told us about it since it was due
    if (r && r.state !== "asked" && ((r.newDate && r.newDate >= today) || mytDay(new Date(r.at)) >= o.deliveryDate!)) return false;
    return (!!o.sent || !!postedIn(c, chat)) && !supplierWord(c, chat);
  });
}

export function askText(orders: Pick<OpenOrder, "orderNumber" | "outlet" | "deliveryDate">[], contact?: string | null): string {
  const line = (o: (typeof orders)[number]) => `${o.orderNumber}, ${o.outlet}, due ${dayWords(o.deliveryDate!)}`;
  const one = orders.length === 1;
  return [
    `Hi${contact ? ` ${contact}` : ""},`,
    one
      ? `May we check on this order? We have not recorded the delivery yet:\n${line(orders[0])}`
      : `May we check on these orders? We have not recorded the deliveries yet:\n${orders.map((o) => `- ${line(o)}`).join("\n")}`,
    `If ${one ? "it has" : "they have"} been delivered, kindly share the delivery order. If not, please let us know the new delivery date.`,
    "Thank you.\nCelsius Coffee Procurement",
  ].join("\n\n");
}

export type AskPayload = { supplierId: string; group: string; orderIds: string[]; orderNumbers: string[]; text: string };

/** One card per supplier. The key is its orders, so an answered card is not asked again for the same orders. */
export function askProposals(orders: OpenOrder[], today: string): Proposal[] {
  const by = new Map<string, OpenOrder[]>();
  for (const o of ordersToAsk(orders, today)) by.set(o.supplierId!, [...(by.get(o.supplierId!) ?? []), o]);
  return [...by.entries()].map(([supplierId, list]) => {
    const sorted = [...list].sort((a, b) => a.orderNumber.localeCompare(b.orderNumber));
    const { supplier, group } = sorted[0];
    const text = askText(sorted, sorted[0].contact);
    const payload: AskPayload = { supplierId, group: group!, orderIds: sorted.map((o) => o.id), orderNumbers: sorted.map((o) => o.orderNumber), text };
    return {
      key: `buyer:ask:${supplierId}:${payload.orderNumbers.join("+")}`, agent: "buyer", job: "B6", outletId: null, level: "L1",
      title: supplier, label: "Ask the supplier",
      summary: `Message for the group "${group}" about ${sorted.length} late ${sorted.length === 1 ? "order" : "orders"}`,
      attention: "warn", facts: [text], factsShown: 1, decider: "an owner or admin",
      actions: [
        { key: "send", label: "Send to group", primary: true, sends: supplier, ask: `Send this to "${group}" from 019-785 1512?\n\n${text}` },
        { key: "skip", label: "Don't send" },
      ],
      expiresAt: new Date(`${today}T23:59:59+08:00`).toISOString(), payload, ref: { kind: "supplier", id: supplierId },
    } satisfies Proposal;
  });
}

/** B6's hard checks: it names a group, and the words name exactly the orders the card holds. */
export function verifyAsk(p: Proposal): string[] {
  const d = p.payload as Partial<AskPayload> | undefined;
  if (!d?.supplierId || !d.group || !d.text || !d.orderNumbers?.length) return ["the card has no supplier, group, orders or message"];
  const out = cleanText(p);
  for (const n of d.orderNumbers) if (!d.text.includes(n)) out.push(`the message leaves out ${n}`);
  if (d.orderIds?.length !== d.orderNumbers.length) out.push("the card's orders don't match its message");
  return out;
}

export const GROUP_SETTINGS_KEY = "supplier_groups";

/**
 * The phone's two switches, both off until an owner turns them on: `sending`
 * for messages and replies, and `sendOrders` on top of it for purchase orders,
 * which go out by hand from Office until then.
 */
export async function groupSwitches(db: Pick<PrismaClient, "$queryRaw">): Promise<{ sending: boolean; orders: boolean }> {
  const rows = await db.$queryRaw<{ on: boolean | null; orders: boolean | null }[]>`
    select (value->>'sending')::boolean as on, (value->>'sendOrders')::boolean as orders from app_settings where key = ${GROUP_SETTINGS_KEY}`;
  const sending = rows[0]?.on === true;
  return { sending, orders: sending && rows[0]?.orders === true };
}

export const groupSendingOn = async (db: Pick<PrismaClient, "$queryRaw">) => (await groupSwitches(db)).sending;

type DecideDb = Pick<PrismaClient, "$queryRaw" | "$executeRaw" | "supplierOutbox" | "supplierGroupMessage">;

/** A person's press on a Buyer card. Send queues the exact words shown, once; every other button is only recorded. */
export async function decideBuyerCard(db: DecideDb, p: Proposal, action: string, by: { id: string; name: string }): Promise<{ done: string | null; recorded: boolean; error: string | null }> {
  if (!p.actions.some((a) => a.key === action)) return { done: null, recorded: false, error: `No ${action} on this card` };
  if (action !== "send" || (p.job !== "B6" && p.job !== "B8")) return { done: null, ...(await recordDecision(db, { key: p.key, action, by: by.name })) };
  const issues = p.job === "B6" ? verifyAsk(p) : verifyReply(p);
  if (issues.length) return { done: null, recorded: false, error: `Not sent: ${issues[0]}` };
  if (!(await groupSendingOn(db))) return { done: null, recorded: false, error: "Not sent. Sending from 019-785 1512 is not switched on yet." };
  const d = p.payload as AskPayload | ReplyPayload;
  // a reply answers the conversation as it was read: once someone wrote again, it may no longer fit
  if ("readTo" in d && (await db.supplierGroupMessage.count({ where: { supplierId: d.supplierId, sentAt: { gt: new Date(d.readTo) } } })))
    return { done: null, recorded: false, error: "Not sent. Someone wrote in the group after this reply was drafted. A new one comes after the next reading." };
  // the card's key is unique in the outbox: two presses queue one message
  await db.supplierOutbox.upsert({
    where: { proposalKey: p.key }, update: {},
    create: { supplierId: d.supplierId, orderIds: d.orderIds, source: "buyer", proposalKey: p.key, body: d.text, approvedById: by.id },
  });
  return { done: `Approved. It goes to "${d.group}" from the procurement phone.`, ...(await recordDecision(db, { key: p.key, action, by: by.name })) };
}
