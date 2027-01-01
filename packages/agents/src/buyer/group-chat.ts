// What a supplier's WhatsApp group says about an order. Pure.
//
// The groups rarely quote our order numbers (2 of 224 messages on 31 Dec 2026):
// orders are typed as an outlet and a list. So an order counts as seen in the
// group when its number is quoted, or when one of us posted a list naming the
// outlet between the day it was made and the day it was due.
export type GroupMessage = { at: string; ours: boolean; sender: string | null; text: string };

/** Someone who writes in this many different suppliers' groups is one of us: WhatsApp gives no phone numbers there. */
export const OUR_SIDE_GROUPS = 3;

/** "Celsius Coffee Putrajaya" → "putrajaya" */
export const outletWord = (outlet: string) => outlet.replace(/celsius|coffee|sdn|bhd/gi, " ").replace(/\s+/g, " ").trim().toLowerCase();

export const quotes = (text: string, orderNumber: string) => {
  const flat = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return !!orderNumber && flat(text).includes(flat(orderNumber));
};

const isList = (text: string) => text.split("\n").filter((l) => /\d/.test(l)).length >= 2;

export type ChatOrder = { orderNumber: string; outlet: string; createdAt: string; deliveryDate: string | null };

/** The message that put this order to the supplier, if the group shows one. */
export function postedIn(order: ChatOrder, chat: GroupMessage[]): GroupMessage | null {
  const word = outletWord(order.outlet);
  const until = order.deliveryDate ? `${order.deliveryDate}T23:59:59+08:00` : null;
  return chat.find((m) => quotes(m.text, order.orderNumber))
    ?? chat.find((m) => m.ours && word !== "" && m.text.toLowerCase().includes(word) && isList(m.text)
      && Date.parse(m.at) >= Date.parse(order.createdAt) && (!until || Date.parse(m.at) <= Date.parse(until)))
    ?? null;
}

/** The supplier's newest message from the order's delivery day on that names the order or its outlet. */
export function supplierWord(order: ChatOrder, chat: GroupMessage[]): GroupMessage | null {
  if (!order.deliveryDate) return null;
  const from = Date.parse(`${order.deliveryDate}T00:00:00+08:00`);
  const word = outletWord(order.outlet);
  return [...chat].sort((a, b) => b.at.localeCompare(a.at)).find((m) => !m.ours && Date.parse(m.at) >= from
    && (quotes(m.text, order.orderNumber) || (word !== "" && m.text.toLowerCase().includes(word)))) ?? null;
}

/** One line of a message, short enough for a card. */
export const quoteOf = (m: GroupMessage, max = 120) => {
  const t = m.text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
