// The Stock controller's checks at Celsius (docs/agents/stock-controller/birth-kit.md).
// Pure: rows in, cards out. Reads are ./load.ts; the schedule is ./jobs.ts.
//
// The system's own expected quantity (StockBalance) is not trusted: it only
// goes up, because sales do not take stock off it yet. So a count is checked
// against what should be there worked out from the records, item by item:
//
//   should be = the last count + received + transfers in − transfers out
//             − waste and other losses recorded − what the recipes say sales used
//
// and the gap is what was counted minus that, in RM at the cheapest supplier
// price. Each gap gets the likeliest reason the records point to.
import type { Proposal } from "../core/proposal";

const rm = (n: number) => `RM ${Math.abs(n).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const qty = (n: number) => (Math.abs(n) >= 100 ? Math.round(n).toLocaleString("en-MY") : String(Math.round(n * 100) / 100));
const dayWords = (ymd: string) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }).format(new Date(`${ymd}T00:00:00Z`));

// ─── S1 count check ─────────────────────────────────────────────────────────

/** Gaps smaller than this are not listed one by one. */
export const GAP_MIN_RM = 20;
/** A count short by this much in all is a red card for the owner. */
export const COUNT_ALERT_RM = 500;

export type ItemMoves = {
  productId: string; item: string; baseUom: string;
  /** base units; null when this item was not in the last count */
  lastCount: number | null;
  counted: number;
  received: number; transfersIn: number; transfersOut: number; losses: number;
  /** base units the recipes say sales used; null when no recipe uses it */
  recipeUse: number | null;
  /** RM per base unit; null when no supplier price is known */
  cost: number | null;
  /** deliveries billed to the outlet for this item that nobody received in the app */
  billedNotReceived: number;
};

export type Gap = { productId: string; item: string; baseUom: string; expected: number; counted: number; gap: number; rm: number; reason: string; slip: boolean };

/**
 * When what should be there and what was counted are both above zero and one is this many times the other, it is a
 * unit or typing slip (g against kg, packs against units), not a loss.
 */
export const SLIP_X = 20;

/** The likeliest reason for a gap, from the records. Pure. */
export function reasonFor(m: ItemMoves, gap: number): string {
  if (gap > 0) {
    if (m.billedNotReceived > 0) return "A delivery was billed but never received in the app: receive it so the books match";
    if (m.recipeUse != null && m.recipeUse > 0) return "More left than the recipes say: portions may be smaller than the recipe, or the recipe is wrong";
    return "More than the records show: a delivery or transfer in was not keyed in, or the last count was short";
  }
  if (m.recipeUse == null) return "Short, and no recipe uses it: used without a record (cleaning, staff, prep) or lost. Record waste and staff use";
  if (m.losses === 0) return "Short, and no waste was recorded: used above the recipe, binned without a record, or missing";
  return "Short beyond the waste recorded: portions above the recipe, or waste not recorded";
}

/** Every item's gap, in RM, biggest loss first. Items with no last count are left out: there is nothing to start from. Pure. */
export function countGaps(items: ItemMoves[]): { gaps: Gap[]; checked: number; skipped: number } {
  const gaps: Gap[] = [];
  let skipped = 0;
  for (const m of items) {
    if (m.lastCount == null || m.cost == null) { skipped++; continue; }
    const expected = m.lastCount + m.received + m.transfersIn - m.transfersOut - m.losses - (m.recipeUse ?? 0);
    const gap = m.counted - expected;
    const lo = Math.min(expected, m.counted), hi = Math.max(expected, m.counted);
    const slip = lo > 0 && hi >= SLIP_X * lo;
    const reason = slip ? "Likely a unit slip (packs against units, or g against kg) in this count or an earlier record: fix the line before reading it as a loss"
      : expected < 0 ? "More used than ever came in: a delivery not received in the app, or a recipe that uses too much" : reasonFor(m, gap);
    gaps.push({ productId: m.productId, item: m.item, baseUom: m.baseUom, expected, counted: m.counted, gap, rm: gap * m.cost, reason, slip });
  }
  gaps.sort((a, b) => a.rm - b.rm);
  return { gaps, checked: gaps.length, skipped };
}

export type CountInfo = { countId: string; outletId: string; outlet: string; countDate: string; lastCountDate: string | null; countedBy: string };
export const COUNT_KEY = (countId: string) => `stock:count:${countId}`;

export function countProposal(c: CountInfo, items: ItemMoves[]): Proposal | null {
  if (!c.lastCountDate) return null;
  const { gaps, checked, skipped } = countGaps(items);
  if (!checked) return null;
  const slips = gaps.filter((g) => g.slip && Math.abs(g.rm) >= GAP_MIN_RM);
  const real = gaps.filter((g) => !g.slip);
  const big = real.filter((g) => Math.abs(g.rm) >= GAP_MIN_RM);
  const short = real.filter((g) => g.rm < 0).reduce((a, g) => a + g.rm, 0);
  const over = real.filter((g) => g.rm > 0).reduce((a, g) => a + g.rm, 0);
  const line = (g: Gap) => `${g.item}: counted ${qty(g.counted)} ${g.baseUom}, should be ${qty(g.expected)}, ${g.gap < 0 ? "short" : "over"} ${qty(Math.abs(g.gap))} (${rm(g.rm)}). ${g.reason}`;
  return {
    key: COUNT_KEY(c.countId), agent: "stock-controller", job: "S1", outletId: c.outletId, level: "L1",
    title: `${c.outlet} count, ${dayWords(c.countDate)}`, label: "Count check",
    summary: `${rm(short)} short and ${rm(over)} over since the count on ${dayWords(c.lastCountDate)}, ${plural(big.length, "item")} worth looking at${slips.length ? `, ${plural(slips.length, "likely unit slip")}` : ""}`,
    attention: -short >= COUNT_ALERT_RM ? "danger" : big.length ? "warn" : "info",
    facts: [
      ...big.map(line),
      ...slips.map((g) => `${g.item}: counted ${qty(g.counted)} ${g.baseUom}, should be ${qty(g.expected)}. ${g.reason}`),
      `Checked ${plural(checked, "item")} against the records${skipped ? `; ${skipped} had no earlier count or no price, so they could not be checked` : ""}. Counted by ${c.countedBy}`,
    ],
    factsShown: 6, decider: "the area manager", value: rm(short), amountRm: -short,
    actions: [{ key: "handled", label: "Checked", primary: true }],
    ref: { kind: "stock-count", id: c.countId },
    payload: { shortRm: short, overRm: over, gaps: big.map((g) => ({ productId: g.productId, gap: g.gap, rm: g.rm })), slips: slips.map((g) => g.productId) },
  };
}

// ─── S2 count discipline ────────────────────────────────────────────────────

/** A full count at least this often. */
export const FULL_COUNT_DAYS = 35;

export type OutletCounts = {
  outlet: string;
  /** YYYY-MM-DD of the last full (monthly) count; null when none */
  lastFull: string | null;
  /** counts in the last 30 days that one person counted and finalised alone */
  alone: { date: string; by: string }[];
  /** counts submitted more than 2 days ago and still not reviewed */
  unreviewed: number;
  /** counts in the last 30 days finalised by someone who is not a manager */
  staffFinalised: number;
  /** count lines in the last 30 days off the system with no reason given, and all lines off */
  noReason: { lines: number; of: number };
};

export const DISCIPLINE_KEY = (day: string) => `stock:discipline:${day}`;

export function disciplineProposal(day: string, outlets: OutletCounts[]): Proposal | null {
  const age = (d: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000);
  const facts: string[] = [];
  for (const o of outlets) {
    if (!o.lastFull) facts.push(`${o.outlet}: no full count on record. Count everything this week`);
    else if (age(o.lastFull) > FULL_COUNT_DAYS) facts.push(`${o.outlet}: last full count ${dayWords(o.lastFull)}, ${age(o.lastFull)} days ago. Count everything this week`);
    for (const a of o.alone) facts.push(`${o.outlet}: the count on ${dayWords(a.date)} was counted and finalised by ${a.by} alone. A second person should count with them`);
    if (o.unreviewed) facts.push(`${o.outlet}: ${plural(o.unreviewed, "count")} waiting more than 2 days for a manager's review`);
    if (o.staffFinalised) facts.push(`${o.outlet}: ${plural(o.staffFinalised, "count")} finalised by staff, not a manager. A manager should review before a count is final`);
    if (o.noReason.lines) facts.push(`${o.outlet}: ${o.noReason.lines} of ${plural(o.noReason.of, "line")} off the system have no reason. Give each a reason when the count is reviewed`);
  }
  if (!facts.length) return null;
  return {
    key: DISCIPLINE_KEY(day), agent: "stock-controller", job: "S2", outletId: null, level: "L1",
    title: "Stock counts to put right", label: "Counts", summary: plural(facts.length, "thing") + " to put right",
    attention: "warn", facts, factsShown: 6, decider: "the area manager",
    actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: new Date(`${day}T23:59:59+08:00`).toISOString(),
  };
}

// ─── S3 losses review ───────────────────────────────────────────────────────

export type LossRow = { outlet: string; type: string; item: string; rm: number; photo: boolean; reason: string | null };
export const LOSS_KEY = (week: string) => `stock:losses:${week}`;
const TYPE_WORDS: Record<string, string> = { WASTAGE: "waste", BREAKAGE: "breakage", EXPIRED: "expired", THEFT: "theft", SPILLAGE: "spillage", USED_NOT_RECORDED: "used, not recorded", CORRECTION: "count correction" };

/** Last week's recorded losses by outlet and type, the top items, and the ones with no photo. Pure. */
export function lossProposal(week: string, weekLabel: string, rows: LossRow[]): Proposal | null {
  if (!rows.length) return null;
  const total = rows.reduce((a, r) => a + r.rm, 0);
  const outlets = [...new Set(rows.map((r) => r.outlet))].sort();
  const byOutlet = outlets.map((o) => {
    const rs = rows.filter((r) => r.outlet === o);
    const types = new Map<string, number>();
    for (const r of rs) types.set(r.type, (types.get(r.type) ?? 0) + r.rm);
    return `${o}: ${rm(rs.reduce((a, r) => a + r.rm, 0))} (${[...types].sort((a, b) => b[1] - a[1]).map(([t, v]) => `${TYPE_WORDS[t] ?? t.toLowerCase()} ${rm(v)}`).join(", ")})`;
  });
  const items = new Map<string, number>();
  for (const r of rows) items.set(`${r.outlet}|${r.item}`, (items.get(`${r.outlet}|${r.item}`) ?? 0) + r.rm);
  const top = [...items].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k.split("|")[1]} at ${k.split("|")[0]}: ${rm(v)}. What stops it next week?`);
  const theft = rows.filter((r) => r.type === "THEFT");
  const noPhoto = rows.filter((r) => !r.photo && r.rm >= 20);
  return {
    key: LOSS_KEY(week), agent: "stock-controller", job: "S3", outletId: null, level: "L1",
    title: `Stock losses, ${weekLabel}`, label: "Losses review",
    summary: `${rm(total)} recorded as lost across ${plural(outlets.length, "outlet")}${theft.length ? `, including ${plural(theft.length, "theft record")}` : ""}`,
    attention: theft.length ? "danger" : "info",
    facts: [
      ...theft.map((r) => `Theft recorded at ${r.outlet}: ${r.item}, ${rm(r.rm)}${r.reason ? ` (${r.reason})` : ""}`),
      ...top, ...byOutlet,
      ...(noPhoto.length ? [`${plural(noPhoto.length, "loss", "losses")} of RM 20 or more had no photo`] : []),
    ],
    factsShown: 6, decider: "the area manager", value: rm(total), amountRm: total,
    actions: [{ key: "handled", label: "Reviewed", primary: true }],
  };
}

// ─── S4 transfers not received ──────────────────────────────────────────────

export const TRANSFER_DAYS = 2;
export type OpenTransfer = { id: string; from: string; to: string; status: string; createdAt: string; rm: number | null; items: number };
export const TRANSFER_KEY = (day: string) => `stock:transfers:${day}`;

export function transferProposal(day: string, now: Date, transfers: OpenTransfer[]): Proposal | null {
  const stuck = transfers.filter((t) => now.getTime() - Date.parse(t.createdAt) > TRANSFER_DAYS * 86_400_000);
  if (!stuck.length) return null;
  const value = stuck.reduce((a, t) => a + (t.rm ?? 0), 0);
  return {
    key: TRANSFER_KEY(day), agent: "stock-controller", job: "S4", outletId: null, level: "L1",
    title: "Transfers not received", label: "Transfers",
    summary: `${plural(stuck.length, "transfer")} older than ${TRANSFER_DAYS} days not received at the other end`,
    attention: "warn",
    facts: [...stuck.map((t) => `${t.from} to ${t.to}, ${plural(t.items, "item")}${t.rm != null ? `, ${rm(t.rm)}` : ""}, made ${dayWords(t.createdAt.slice(0, 10))}, still ${t.status.toLowerCase().replace("_", " ")}`),
      "Until the other outlet receives it, the stock sits on neither outlet's books"],
    factsShown: 6, decider: "the area manager", value: rm(value), amountRm: value,
    actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: new Date(`${day}T23:59:59+08:00`).toISOString(),
  };
}

// ─── S5 use first ───────────────────────────────────────────────────────────

export const USE_FIRST_DAYS = 3;
export type DueLot = { outletId: string; outlet: string; item: string; qty: number; uom: string; expiry: string };
export const USE_FIRST_KEY = (outletId: string, day: string) => `stock:usefirst:${outletId}:${day}`;

export function useFirstProposals(day: string, lots: DueLot[]): Proposal[] {
  const outlets = [...new Set(lots.map((l) => l.outletId))];
  return outlets.map((id) => {
    const ls = lots.filter((l) => l.outletId === id).sort((a, b) => a.expiry.localeCompare(b.expiry));
    const past = ls.filter((l) => l.expiry < day);
    return {
      key: USE_FIRST_KEY(id, day), agent: "stock-controller", job: "S5", outletId: id, level: "L1" as const,
      title: `${ls[0].outlet}: use first`, label: "Use first",
      summary: `${plural(ls.length, "delivery", "deliveries")} reach their use-by within ${USE_FIRST_DAYS} days${past.length ? `, ${past.length} already past it` : ""}`,
      attention: past.length ? "warn" as const : "info" as const,
      facts: ls.map((l) => `${l.item}, ${qty(l.qty)} ${l.uom} received: use by ${dayWords(l.expiry)}${l.expiry < day ? ". Past its date: bin it and record the waste" : ""}`),
      factsShown: 8, decider: "the outlet manager",
      actions: [{ key: "handled", label: "Done", primary: true }],
      expiresAt: new Date(`${day}T23:59:59+08:00`).toISOString(),
    };
  });
}
