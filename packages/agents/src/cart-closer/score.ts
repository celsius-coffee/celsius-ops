// The closer's north star (Ammar, 23 Dec 2026: "make sure they close deal"):
// the share of cart enquiries that end in a payment, and where the rest stop.
// Pure: chats in, card out.
import type { Proposal } from "../core/proposal";
import type { CartChat } from "./chats";
import type { CartLessonBook } from "./lessons";

export type Funnel = { enquired: number; replied: number; quoted: number; terms: number; paid: number; paidRm: number };

export function funnel(chats: CartChat[]): Funnel {
  const n = (f: (c: CartChat) => boolean) => chats.filter(f).length;
  return {
    enquired: chats.length,
    replied: n((c) => c.quoted || c.lines.filter((l) => l.who === "customer").length >= 2),
    quoted: n((c) => c.quoted), terms: n((c) => c.terms), paid: n((c) => !!c.paid),
    paidRm: chats.reduce((s, c) => s + (c.paid?.paidRm ?? 0), 0),
  };
}

const STEPS = [
  ["enquired", "replied", "said nothing after the greeting"],
  ["replied", "quoted", "chatted but did not send the form"],
  ["quoted", "terms", "got the quotation but did not tap Proceed"],
  ["terms", "paid", "saw the terms but did not pay"],
] as const;

/** Where most enquiries stop; null when none did. */
export function biggestDrop(f: Funnel): { lost: number; of: number; words: string } | null {
  const drops = STEPS.map(([a, b, words]) => ({ lost: f[a] - f[b], of: f[a], words })).filter((d) => d.lost > 0);
  return drops.sort((a, b) => b.lost - a.lost)[0] ?? null;
}

const share = (f: Funnel) => (f.enquired ? `${f.paid} of ${f.enquired} (${Math.round((f.paid / f.enquired) * 100)}%)` : "none");
export const CLOSING_KEY = (week: string) => `cart-closer:closing:${week}`;

export function closingProposal(week: string, now: Funnel, before: Funnel, book: CartLessonBook, expiresAt: string): Proposal | null {
  if (!now.enquired) return null;
  const drop = biggestDrop(now);
  const active = book.lessons.filter((l) => l.status === "active");
  return {
    key: CLOSING_KEY(week), agent: "cart-closer", job: "CC2", outletId: null, level: "L1",
    title: "Coffee cart deals closed", label: "Closing rate",
    summary: `${now.paid} of ${now.enquired} cart enquiries in the last 4 weeks ended in a payment`,
    attention: "info", value: `${Math.round((now.paid / now.enquired) * 100)}%`,
    facts: [
      `4 weeks before: ${before.enquired ? `${share(before)} paid` : "no enquiries"}`,
      `Step by step: ${now.enquired} enquired, ${now.replied} replied, ${now.quoted} got a quotation, ${now.terms} saw the terms, ${now.paid} paid`,
      ...(drop ? [`Most stopped here: ${drop.lost} of ${drop.of} ${drop.words}`] : []),
      `Paid so far on these enquiries: RM ${now.paidRm.toLocaleString("en-MY")}`,
      `${active.length} lesson${active.length === 1 ? "" : "s"} in use${active[0] ? `, newest: "${[...active].sort((a, b) => (b.activeAt ?? "").localeCompare(a.activeAt ?? ""))[0].tip}"` : ""}`,
      ...(now.enquired < 20 ? ["Fewer than 20 enquiries: too few to say whether the lessons moved the rate"] : []),
    ],
    factsShown: 6, decider: "the owner",
    actions: [{ key: "handled", label: "Seen", primary: true }],
    expiresAt, payload: { now, before },
  };
}
