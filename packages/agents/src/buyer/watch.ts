// The Buyer's checks at Celsius (docs/agents/buyer/birth-kit.md). Pure: rows
// in, cards out, so every rule is tested without a database. The reads are
// ./load.ts; the schedule is ./jobs.ts.
//
// The Buyer does not draft orders here: the procurement loop already does
// (its automations are the Buyer's, roles.ts). These are the jobs nobody
// did: orders nobody confirmed or received, price rises, short deliveries,
// a monthly score per supplier, and items with only one supplier.
import type { Proposal } from "../core/proposal";
import { cleanText, isAmount } from "../core/checks";
import { mytDay } from "../core/time";
import { postedIn, quoteOf, supplierWord, type GroupMessage } from "./group-chat";
import type { OrderReading } from "./read-chats";

const DAY = 86_400_000;
const rm = (n: number) => `RM ${n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayWords = (ymd: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(new Date(`${ymd}T00:00:00Z`));
const endOfDayMyt = (ymd: string) => new Date(`${ymd}T23:59:59+08:00`).toISOString();

// ─── B1 deliveries not received ─────────────────────────────────────────────
// Celsius never records a supplier's confirmation (Order.confirmedAt is never
// set), so the chase is about arrival: an order past its delivery day with no
// receiving is either not here (ask the supplier) or here and not received in
// the app (the outlet must receive it, or the bill can't be matched).

/** Orders due in the last this-many days are listed one by one; older ones are counted as the backlog. */
export const CHASE_RECENT_DAYS = 7;

export type OpenOrder = {
  id: string; orderNumber: string; outlet: string; supplier: string; total: number;
  status: string;
  /** YYYY-MM-DD, Malaysia time; null when no delivery day was set */
  deliveryDate: string | null;
  received: boolean;
  supplierId?: string | null;
  createdAt?: string;
  /** marked as sent in Office */
  sent?: boolean;
  /** a real bill from the supplier is on the order */
  billed?: string | null;
  /** a message about it already went, or is waiting to go, to the supplier's group */
  asked?: boolean;
  /** the supplier's WhatsApp group on 019-785 1512, and what was said there lately */
  group?: string | null;
  chat?: GroupMessage[];
  /** what the Buyer understood about this order from the whole conversation (B8) */
  reading?: OrderReading | null;
  /** who to greet there */
  contact?: string | null;
};

/** What to do about one late order, from its bill and the supplier's group. Pure. */
export function chaseAdvice(o: OpenOrder): string {
  const receive = `If it came, ${o.outlet} should receive it in the app`;
  if (o.billed) return `Bill ${o.billed} is in, so it has likely arrived: ${o.outlet} should receive it in the app`;
  if (o.reading && o.reading.state !== "asked") {
    const r = o.reading;
    return `${o.supplier} in the group on ${dayWords(mytDay(new Date(r.at)))}: "${r.said}"${r.newDate ? ` (now ${dayWords(r.newDate)})` : ""}. ${receive}`;
  }
  if (o.group) {
    const c = { ...o, createdAt: o.createdAt ?? "" };
    const said = supplierWord(c, o.chat ?? []);
    if (said) return `${o.supplier} in the group on ${dayWords(new Date(Date.parse(said.at) + 8 * 3_600_000).toISOString().slice(0, 10))}: "${quoteOf(said)}". ${receive}`;
    if (!o.sent && !postedIn(c, o.chat ?? [])) return `It was never marked as sent, and the group shows no such order: check ${o.supplier} got it`;
  }
  return `${receive}; if not, ask ${o.supplier}`;
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

/** Orders past their delivery day with nothing received: the recent ones, and the older backlog. Pure. */
export function chaseLists(orders: OpenOrder[], today: string) {
  const late = orders.filter((o) => !o.received && o.deliveryDate != null && o.deliveryDate < today
    && ["APPROVED", "SENT", "CONFIRMED", "AWAITING_DELIVERY"].includes(o.status));
  const recent = late.filter((o) => daysBetween(o.deliveryDate!, today) <= CHASE_RECENT_DAYS);
  const backlog = late.filter((o) => daysBetween(o.deliveryDate!, today) > CHASE_RECENT_DAYS);
  return { recent, backlog };
}

export const CHASE_KEY = (day: string) => `buyer:chase:${day}`;

export function chaseProposal(orders: OpenOrder[], today: string): Proposal | null {
  const { recent, backlog } = chaseLists(orders, today);
  if (!recent.length && !backlog.length) return null;
  const backlogRm = backlog.reduce((a, o) => a + o.total, 0);
  const value = recent.reduce((a, o) => a + o.total, 0);
  return {
    key: CHASE_KEY(today), agent: "buyer", job: "B1", outletId: null, level: "L1",
    title: "Deliveries not received", label: "Chase",
    summary: recent.length
      ? `${plural(recent.length, "order")} due in the last ${CHASE_RECENT_DAYS} days with nothing received, ${rm(value)}`
      : `No recent order is missing; ${plural(backlog.length, "older order")} still open`,
    attention: recent.length ? "warn" : "info",
    facts: [
      ...recent.sort((a, b) => a.deliveryDate!.localeCompare(b.deliveryDate!)).map((o) =>
        `${o.orderNumber}, ${o.supplier} to ${o.outlet}, ${rm(o.total)}: due ${dayWords(o.deliveryDate!)}, nothing received. ${chaseAdvice(o)}`),
      ...(backlog.length ? [`${plural(backlog.length, "order")} (${rm(backlogRm)}) are more than ${CHASE_RECENT_DAYS} days past their day and still open: receive them if they came, cancel them if not`] : []),
    ],
    factsShown: 6, decider: "the purchasing person", value: rm(value), amountRm: value,
    actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: endOfDayMyt(today),
    payload: { recent: recent.map((o) => o.id), backlog: backlog.length, backlogRm, today, recentRm: recent.map((o) => o.total) },
  };
}

/**
 * B1's hard checks: every order listed once, every amount real, the card's value the sum of the orders it lists, and
 * the summary counting the orders the card holds.
 */
export function verifyChase(p: Proposal): string[] {
  const d = p.payload as { recent?: string[]; backlog?: number; backlogRm?: number; recentRm?: number[] } | undefined;
  if (!d?.recent || !d.recentRm) return ["the card carries no orders to check"];
  const out = cleanText(p);
  if (new Set(d.recent).size !== d.recent.length) out.push("an order is listed twice");
  if (d.recentRm.length !== d.recent.length || !d.recentRm.every(isAmount)) out.push("an order's amount is missing or not a real amount");
  const sum = d.recentRm.filter(isAmount).reduce((a, n) => a + n, 0);
  if (!isAmount(p.amountRm) || Math.abs(sum - p.amountRm) > 0.01) out.push(`the card's value (${p.amountRm}) is not the sum of its orders (${Math.round(sum * 100) / 100})`);
  if (!isAmount(d.backlogRm) || !Number.isInteger(d.backlog) || (d.backlog ?? 0) < 0) out.push("the backlog is not a real count and amount");
  if (d.recent.length && !p.summary.startsWith(`${d.recent.length} order`)) out.push(`the summary doesn't count the ${d.recent.length} orders listed`);
  return out;
}

// ─── B2 price watch ─────────────────────────────────────────────────────────
// Celsius keeps no price history (PriceHistory is empty and price lists are
// not updated), so prices are read from the order lines: each item's price on
// an order against its price on that supplier's order before.

/** A rise at or above this is shown; two of them in 90 days asks for another quote. */
export const PRICE_RISE_PCT = 10;
/** A jump this many times the last price is far more likely a unit or keying mistake than a rise. */
export const KEYING_X = 5;

export type PriceLine = { supplierId: string; supplier: string; key: string; item: string; unitPrice: number; at: string; orderNumber: string };
export type PriceChange = { supplierId: string; supplier: string; key: string; item: string; oldPrice: number; newPrice: number; pct: number; at: string; orderNumber: string };

/** Each line's change on the same supplier's previous line for the item (lines in time order). Pure. */
export function priceChanges(lines: PriceLine[]): PriceChange[] {
  const last = new Map<string, PriceLine>();
  const out: PriceChange[] = [];
  for (const l of [...lines].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!(l.unitPrice > 0)) continue;
    const k = `${l.supplierId}|${l.key}`;
    const p = last.get(k);
    if (p && Math.abs(l.unitPrice - p.unitPrice) > 1e-9) {
      out.push({ supplierId: l.supplierId, supplier: l.supplier, key: l.key, item: l.item, oldPrice: p.unitPrice, newPrice: l.unitPrice, pct: ((l.unitPrice - p.unitPrice) / p.unitPrice) * 100, at: l.at, orderNumber: l.orderNumber });
    }
    last.set(k, l);
  }
  return out;
}

export const PRICE_KEY = (week: string) => `buyer:prices:${week}`;

/** This week's rises of PRICE_RISE_PCT or more (`weekFrom` ISO onwards), keying slips apart, and items up twice in 90 days. Pure. */
export function priceProposal(week: string, weekFrom: string, changes: PriceChange[]): Proposal | null {
  const thisWeek = changes.filter((c) => c.at >= weekFrom);
  const slips = thisWeek.filter((c) => c.newPrice >= c.oldPrice * KEYING_X || c.newPrice * KEYING_X <= c.oldPrice);
  const rises = thisWeek.filter((c) => c.pct >= PRICE_RISE_PCT - 1e-9 && !slips.includes(c)).sort((a, b) => b.pct - a.pct);
  if (!rises.length && !slips.length) return null;
  const count = new Map<string, number>();
  for (const c of changes) if (c.pct >= PRICE_RISE_PCT - 1e-9 && c.newPrice < c.oldPrice * KEYING_X) count.set(`${c.supplierId}|${c.key}`, (count.get(`${c.supplierId}|${c.key}`) ?? 0) + 1);
  const twice = rises.filter((c) => (count.get(`${c.supplierId}|${c.key}`) ?? 0) >= 2);
  return {
    key: PRICE_KEY(week), agent: "buyer", job: "B2", outletId: null, level: "L1",
    title: "Price rises this week", label: "Price watch",
    summary: [
      rises.length ? `${plural(rises.length, "item")} up ${PRICE_RISE_PCT}% or more${twice.length ? `, ${twice.length} for the second time in 90 days` : ""}` : "",
      slips.length ? `${plural(slips.length, "price")} that ${slips.length === 1 ? "looks" : "look"} mistyped` : "",
    ].filter(Boolean).join("; "),
    attention: twice.length || slips.length ? "warn" : "info",
    facts: [
      ...slips.map((c) => `${c.item} from ${c.supplier} on ${c.orderNumber}: ${rm(c.oldPrice)} to ${rm(c.newPrice)}. Likely a unit or typing mistake: check the order before it is paid`),
      ...twice.map((c) => `${c.item} from ${c.supplier}: up ${PRICE_RISE_PCT}% or more twice in 90 days. Ask another supplier for a quote`),
      ...rises.map((c) => `${c.item} from ${c.supplier}: ${rm(c.oldPrice)} to ${rm(c.newPrice)}, up ${Math.round(c.pct)}% (${c.orderNumber})`),
    ],
    factsShown: 6, decider: "the purchasing person",
    actions: [{ key: "handled", label: "Seen", primary: true }],
    payload: { rises: rises.map((c) => ({ supplierId: c.supplierId, key: c.key, pct: c.pct })), slips: slips.map((c) => c.orderNumber), twice: twice.map((c) => `${c.supplierId}|${c.key}`) },
  };
}

// ─── B3 short deliveries ────────────────────────────────────────────────────

export const SHORT_PCT = 10;
export const SHORT_MIN_RM = 50;

export type ReceivedLine = { item: string; ordered: number; received: number; unitPrice: number; reason: string | null };
export type Delivery = { receivingId: string; orderNumber: string; outlet: string; supplier: string; receivedAt: string; lines: ReceivedLine[] };

/** The lines short by SHORT_PCT or more, and what they are worth. Pure. */
export function shortLines(d: Delivery) {
  const lines = d.lines.filter((l) => l.ordered > 0 && l.received < l.ordered * (1 - SHORT_PCT / 100) - 1e-9)
    .map((l) => ({ ...l, shortRm: (l.ordered - l.received) * Math.max(0, l.unitPrice) }));
  return { lines, rm: lines.reduce((a, l) => a + l.shortRm, 0) };
}

export const SHORT_KEY = (receivingId: string) => `buyer:short:${receivingId}`;

export function shortProposal(d: Delivery): Proposal | null {
  const s = shortLines(d);
  if (!s.lines.length || s.rm < SHORT_MIN_RM) return null;
  return {
    key: SHORT_KEY(d.receivingId), agent: "buyer", job: "B3", outletId: null, level: "L1",
    title: `${d.supplier}: short delivery`, label: "Short delivery",
    summary: `${d.orderNumber} to ${d.outlet}: ${plural(s.lines.length, "line")} short, ${rm(s.rm)}`,
    attention: "warn",
    facts: [
      ...s.lines.map((l) => `${l.item}: ordered ${l.ordered}, received ${l.received}, ${rm(l.shortRm)}${l.reason ? ` (outlet said: ${l.reason})` : ""}`),
      "Ask the supplier for the rest or a credit note, and pay only what was received",
    ],
    decider: "the purchasing person", value: rm(s.rm), amountRm: s.rm,
    actions: [{ key: "handled", label: "Done", primary: true }],
    ref: { kind: "receiving", id: d.receivingId },
    payload: { orderNumber: d.orderNumber, shortRm: s.rm },
  };
}

// ─── B4 monthly supplier score ──────────────────────────────────────────────

export const SCORE_TARGETS = { onTime: 90, complete: 95 } as const;

export type ScoreOrder = {
  supplierId: string; supplier: string;
  /** YYYY-MM-DD the order was due; null when none was set */
  expected: string | null;
  /** YYYY-MM-DD of its first receiving; null when nothing was received */
  firstReceived: string | null;
  /** cancelled or closed without a receiving: left out of on time */
  closed: boolean;
  lines: { ordered: number; received: number; unitPrice: number }[];
};

export type Ratio = { pct: number | null; n: number; of: number };
export type SupplierScore = { supplierId: string; supplier: string; orders: number; spend: number; onTime: Ratio; complete: Ratio; notReceived: number; misses: string[] };

/** On time, one order: null when it does not count (no day set, not due yet, closed by hand). Pure. */
export function onTimeOf(o: Pick<ScoreOrder, "expected" | "firstReceived" | "closed">, today: string): boolean | null {
  if (!o.expected) return null;
  if (!o.firstReceived) return o.closed || o.expected >= today ? null : false;
  return o.firstReceived <= o.expected;
}

/** Each supplier's score for one month's orders, worst first. Pure. */
export function scoreSuppliers(orders: ScoreOrder[], today: string): SupplierScore[] {
  const by = new Map<string, ScoreOrder[]>();
  for (const o of orders) by.set(o.supplierId, [...(by.get(o.supplierId) ?? []), o]);
  const out: SupplierScore[] = [];
  for (const [supplierId, os] of by) {
    let hit = 0, dated = 0, got = 0, want = 0, full = 0, lines = 0, spend = 0, notReceived = 0;
    for (const o of os) {
      const t = onTimeOf(o, today);
      if (t != null) { dated++; if (t) hit++; }
      for (const l of o.lines) spend += l.ordered * Math.max(0, l.unitPrice);
      if (!o.firstReceived) { if (!o.closed && o.expected && o.expected < today) notReceived++; continue; }
      for (const l of o.lines) {
        if (!(l.ordered > 0)) continue;
        const p = l.unitPrice > 0 ? l.unitPrice : 1;
        want += l.ordered * p; got += Math.min(l.received, l.ordered) * p; lines++;
        if (l.received >= l.ordered - 1e-9) full++;
      }
    }
    const onTime: Ratio = { pct: dated ? (hit / dated) * 100 : null, n: hit, of: dated };
    const complete: Ratio = { pct: want ? (got / want) * 100 : null, n: full, of: lines };
    const misses: string[] = [];
    if (onTime.pct != null && onTime.pct < SCORE_TARGETS.onTime) misses.push("on time");
    if (complete.pct != null && complete.pct < SCORE_TARGETS.complete) misses.push("complete");
    out.push({ supplierId, supplier: os[0].supplier, orders: os.length, spend, onTime, complete, notReceived, misses });
  }
  const gap = (s: SupplierScore) => (s.onTime.pct != null ? Math.max(0, SCORE_TARGETS.onTime - s.onTime.pct) : 0) + (s.complete.pct != null ? Math.max(0, SCORE_TARGETS.complete - s.complete.pct) : 0);
  return out.sort((a, b) => b.misses.length - a.misses.length || gap(b) - gap(a) || b.spend - a.spend);
}

const pctWords = (r: Ratio) => (r.pct == null ? "no data" : `${Math.floor(r.pct + 1e-9)}%`);
export const monthWords = (month: string) => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${month}-01T00:00:00Z`));
export const SCORECARD_KEY = (month: string) => `buyer:scorecard:${month}`;

export function scoreLine(s: SupplierScore): string {
  return `${s.supplier}: ${plural(s.orders, "order")}, ${rm(s.spend)}; on time ${pctWords(s.onTime)}${s.onTime.of ? ` (${s.onTime.n} of ${s.onTime.of})` : ""}, complete ${pctWords(s.complete)}`
    + `${s.notReceived ? `; ${plural(s.notReceived, "order")} never received in the app` : ""}. ${s.misses.length ? `Below target: ${s.misses.join(", ")}` : "On target"}`;
}

export function scorecardProposal(month: string, scores: SupplierScore[], missedBefore: Set<string>): Proposal | null {
  if (!scores.length) return null;
  const below = scores.filter((s) => s.misses.length);
  const repeat = below.filter((s) => missedBefore.has(s.supplierId));
  const noReceipts = scores.reduce((a, s) => a + s.notReceived, 0);
  return {
    key: SCORECARD_KEY(month), agent: "buyer", job: "B4", outletId: null, level: "L1",
    title: `Supplier scorecard, ${monthWords(month)}`, label: "Supplier scorecard",
    summary: below.length ? `${below.length} of ${plural(scores.length, "supplier")} below target${repeat.length ? `, ${repeat.length} for the second month running` : ""}` : `All ${plural(scores.length, "supplier")} on target`,
    attention: repeat.length ? "danger" : below.length ? "warn" : "info",
    facts: [
      ...repeat.map((s) => `Talk to ${s.supplier}: below target two months running (${s.misses.join(", ")})`),
      ...(noReceipts ? [`${plural(noReceipts, "order")} past their day were never received in the app, so they can't be scored. Outlets must receive every delivery`] : []),
      ...scores.map(scoreLine),
      `Targets: on time ${SCORE_TARGETS.onTime}% (arrived on or before the delivery day), complete ${SCORE_TARGETS.complete}% (received against ordered, by value)`,
    ],
    factsShown: repeat.length + 4, decider: "the purchasing person",
    actions: [{ key: "handled", label: "Seen", primary: true }],
    payload: { month, below: below.map((s) => s.supplierId), repeat: repeat.map((s) => s.supplierId) },
  };
}

// ─── B5 one supplier only ───────────────────────────────────────────────────

/** Items bought for at least this much in 90 days need a second supplier. */
export const SINGLE_SOURCE_MIN_RM = 1000;

export type ItemSpend = { productId: string; item: string; spend: number; suppliers: { id: string; name: string }[]; listedElsewhere: number };
export const SINGLE_KEY = (month: string) => `buyer:single:${month}`;

export function singleSourceProposal(month: string, items: ItemSpend[]): Proposal | null {
  const single = items.filter((i) => i.suppliers.length === 1 && i.spend >= SINGLE_SOURCE_MIN_RM && i.listedElsewhere === 0).sort((a, b) => b.spend - a.spend);
  if (!single.length) return null;
  const total = single.reduce((a, i) => a + i.spend, 0);
  return {
    key: SINGLE_KEY(month), agent: "buyer", job: "B5", outletId: null, level: "L1",
    title: "Items with only one supplier", label: "Second supplier",
    summary: `${plural(single.length, "item")} worth ${rm(total)} in 90 days come from one supplier, with no other supplier listed`,
    attention: "info",
    facts: [...single.slice(0, 15).map((i) => `${i.item}: ${rm(i.spend)} from ${i.suppliers[0].name}`), ...(single.length > 15 ? [`and ${single.length - 15} more`] : []),
      "If that supplier fails, these run out. Add a second supplier and its price in Office"],
    factsShown: 6, decider: "the purchasing person", value: rm(total), amountRm: total,
    actions: [{ key: "handled", label: "Seen", primary: true }],
    payload: { items: single.map((i) => i.productId) },
  };
}
