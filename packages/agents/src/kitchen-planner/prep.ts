// The Kitchen planner's prep list at Celsius (docs/agents/kitchen-planner/birth-kit.md).
// Pure: rows in, cards out. Reads and the schedule are ./jobs.ts.
//
// Celsius makes 14 things in-house (sambals, curry paste, bolognese, lamb
// sauce, grilled chicken, nasi lemak ...). Each has a recipe and a batch
// yield in Office, but nothing says how much to make: prep is not logged and
// the last counts of these items are weeks old. The recipes on the menu say
// how much of each a normal day uses, so the list is that, in batches.
import type { Proposal } from "../core/proposal";
import { cleanText } from "../core/checks";
import { moveWords } from "../links";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

export type PrepItem = { productId: string; name: string; baseUom: string; yieldQty: number; yieldUom: string; minutes: number | null };
/** usual use of each prep item on this weekday, in its base unit */
export type PrepUse = Map<string, number>;

/** Convert between g/kg and ml/l; null when the units don't convert. */
export function convert(qty: number, from: string, to: string): number | null {
  const f = from.trim().toLowerCase(), t = to.trim().toLowerCase();
  if (f === t) return qty;
  const table: Record<string, [string, number]> = { g: ["mass", 1], gram: ["mass", 1], kg: ["mass", 1000], ml: ["vol", 1], l: ["vol", 1000], ltr: ["vol", 1000], litre: ["vol", 1000] };
  const a = table[f], b = table[t];
  if (!a || !b || a[0] !== b[0]) return null;
  return (qty * a[1]) / b[1];
}

export type PrepLine = { name: string; use: number; uom: string; batches: number | null; batchSize: string; minutes: number | null; yieldQty?: number; yieldUom?: string };

/** Each prep item used on a usual day: how much, and in whole batches of its recipe. Pure. */
export function prepLines(items: PrepItem[], use: PrepUse): PrepLine[] {
  const out: PrepLine[] = [];
  for (const it of items) {
    const u = use.get(it.productId) ?? 0;
    if (!(u > 0)) continue;
    const inYield = convert(u, it.baseUom, it.yieldUom);
    const batches = inYield != null && it.yieldQty > 0 ? Math.max(1, Math.ceil(inYield / it.yieldQty - 0.05)) : null;
    out.push({
      name: it.name, use: round(u, u < 10 ? 2 : 0), uom: it.baseUom, batches,
      batchSize: `${round(it.yieldQty, 2)} ${it.yieldUom}`,
      minutes: batches != null && it.minutes ? Math.round(batches * it.minutes) : null,
      yieldQty: it.yieldQty, yieldUom: it.yieldUom,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The Forecaster's orders for the day, where its numbers are trusted (../links.ts): the amounts already follow them. */
export type PrepExpect = { orders: number; move: number };

export const PREP_KEY = (outletId: string, day: string) => `kitchen:prep:${outletId}:${day}`;

export function prepProposal(outletId: string, outlet: string, day: string, lines: PrepLine[], basedOn: number, expect?: PrepExpect): Proposal | null {
  if (!lines.length) return null;
  const weekday = DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()];
  const minutes = lines.reduce((a, l) => a + (l.minutes ?? 0), 0);
  return {
    key: PREP_KEY(outletId, day), agent: "kitchen-planner", job: "K1", outletId, level: "L1",
    title: `${outlet}: prep for ${weekday}`, label: "Prep list",
    summary: `${lines.length} items, from a usual ${weekday} (${basedOn} of the last 4)${expect && expect.move !== 1 ? `, ${moveWords(expect.move, "less")}` : ""}${minutes ? `, about ${minutes} min of prep` : ""}`,
    attention: "info",
    facts: [
      ...(expect ? [`The Forecaster expects ${Math.round(expect.orders)} orders today${expect.move !== 1 ? `, so amounts are ${moveWords(expect.move, "less")} than usual` : ", about the usual"}`] : []),
      ...lines.map((l) => `${l.name}: ${l.use} ${l.uom}${l.batches != null ? `, ${l.batches} batch${l.batches === 1 ? "" : "es"} of ${l.batchSize}` : ""}`),
      "Take off what's already in the chiller and still in date",
    ],
    factsShown: 10, decider: "the kitchen lead",
    actions: [{ key: "done", label: "Prepped", primary: true }],
    expiresAt: new Date(`${day}T23:59:59+08:00`).toISOString(),
    payload: { day, lines, ...(expect ? { expect } : {}) },
  };
}

/**
 * K1's hard checks (kit: each line ties to the recipes): every line has a real amount, whole batches, and batches that
 * cover the day's use without making more than one batch too many; the card is for the day its key names.
 */
export function verifyPrep(p: Proposal): string[] {
  const d = p.payload as { day?: string; lines?: PrepLine[] } | undefined;
  if (!d?.lines?.length) return ["the prep list carries no lines to check"];
  const out = cleanText(p);
  if (d.day && !p.key.endsWith(`:${d.day}`)) out.push(`the card's key is not for ${d.day}`);
  for (const l of d.lines) {
    if (!(Number.isFinite(l.use) && l.use > 0)) { out.push(`${l.name}: the amount is not a real amount`); continue; }
    if (l.batches == null) continue;
    if (!Number.isInteger(l.batches) || l.batches < 1) { out.push(`${l.name}: ${l.batches} is not a whole number of batches`); continue; }
    if (!l.yieldQty || !l.yieldUom) continue;
    const need = convert(l.use, l.uom, l.yieldUom);
    if (need == null) continue;
    if (l.batches * l.yieldQty < need * 0.95) out.push(`${l.name}: ${l.batches} batches of ${l.batchSize} don't cover ${l.use} ${l.uom}`);
    else if ((l.batches - 1) * l.yieldQty >= need) out.push(`${l.name}: ${l.batches} batches is more than one too many for ${l.use} ${l.uom}`);
  }
  return out;
}
