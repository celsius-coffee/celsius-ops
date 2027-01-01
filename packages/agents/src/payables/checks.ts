// Payables' checks at Celsius (docs/agents/payables/birth-kit.md). Pure: rows
// in, cards out. The reads are ./load.ts; the schedule is ./jobs.ts.
//
// Office already pays bills (Maybank transfers), matches the bank to them
// (ap-match) and flags suspects on each bill. What nobody did is look back:
// a bill with two bank payments on it, the same bill number paid inside two
// bills, a bill paid over a warning nobody read, old bills still open, and
// money that left for ingredients with no bill behind it.
import type { Proposal } from "../core/proposal";

const rm = (n: number) => `RM ${n.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-09-01" → "1 Sep" (fixed words: ICU spells September "Sept" in some builds) */
const dayWords = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]}`;
const endOfDayMyt = (ymd: string) => new Date(`${ymd}T23:59:59+08:00`).toISOString();
const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;

export type PaidBill = {
  id: string; number: string; supplierId: string | null; supplier: string; outlet: string;
  amount: number; paidAt: string /* YYYY-MM-DD MYT */;
  /** outgoing bank lines linked to this bill */
  bankLines: { amount: number; date: string }[];
};

// ─── P1 paid twice ─────────────────────────────────────────────────────────
// Two signals, each a card of its own that stays answered once answered:
//   a) more money on a bill's bank lines than the bill (two transfers linked);
//   b) the same supplier bill number inside two paid bills ("1255" and "1255, 1258").

/** "1255, 1258" → ["1255", "1258"]; "26-0945, 0938a" → ["260945", "0938"]. Case, dashes and one trailing letter are dropped. */
export function billNumbers(n: string): string[] {
  return n.split(/[,/&;+]|\s+and\s+/i)
    .map((s) => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(\d)[a-z]$/, "$1"))
    .filter((s) => s.length >= 3);
}

export type TwiceCase =
  | { kind: "two-transfers"; bill: PaidBill; extra: number }
  | { kind: "same-number"; first: PaidBill; second: PaidBill; number: string; extra: number };

/** Every case among these paid bills. Pure. */
export function paidTwice(bills: PaidBill[]): TwiceCase[] {
  const out: TwiceCase[] = [];
  for (const b of bills) {
    const paid = sum(b.bankLines.map((l) => l.amount));
    if (b.bankLines.length >= 2 && paid - b.amount > 0.01) out.push({ kind: "two-transfers", bill: b, extra: Math.round((paid - b.amount) * 100) / 100 });
  }
  const bySupplier = new Map<string, PaidBill[]>();
  for (const b of bills) if (b.supplierId) bySupplier.set(b.supplierId, [...(bySupplier.get(b.supplierId) ?? []), b]);
  for (const list of bySupplier.values()) {
    const sorted = [...list].sort((a, b) => a.paidAt.localeCompare(b.paidAt) || a.id.localeCompare(b.id));
    const seen = new Map<string, PaidBill>();
    for (const b of sorted) {
      const nums = billNumbers(b.number);
      const hit = nums.map((n) => [n, seen.get(n)] as const).find(([, p]) => p && p.id !== b.id);
      if (hit) {
        const [number, first] = hit;
        out.push({ kind: "same-number", first: first!, second: b, number, extra: Math.min(first!.amount, b.amount) });
      }
      for (const n of nums) if (!seen.has(n)) seen.set(n, b);
    }
  }
  return out;
}

export const TWICE_KEY = (c: TwiceCase) => c.kind === "two-transfers" ? `payables:twice:transfers:${c.bill.id}` : `payables:twice:number:${c.second.id}`;

export function twiceProposal(c: TwiceCase): Proposal {
  const b = c.kind === "two-transfers" ? c.bill : c.second;
  const facts = c.kind === "two-transfers"
    ? [
        `${c.bill.supplier} bill ${c.bill.number} (${c.bill.outlet}) is ${rm(c.bill.amount)}`,
        ...c.bill.bankLines.map((l) => `Bank transfer of ${rm(l.amount)} on ${dayWords(l.date)} is linked to it`),
        `Look for a refund from ${c.bill.supplier} first. If none, ask for ${rm(c.extra)} back or take it off their next bill`,
      ]
    : [
        `${c.first.supplier} bill number ${c.number} is inside two paid bills`,
        `"${c.first.number}", ${rm(c.first.amount)}, paid ${dayWords(c.first.paidAt)} (${c.first.outlet})`,
        `"${c.second.number}", ${rm(c.second.amount)}, paid ${dayWords(c.second.paidAt)} (${c.second.outlet})`,
        `Check the supplier's invoices: if bill ${c.number} was paid in both, up to ${rm(c.extra)} is owed back`,
      ];
  return {
    key: TWICE_KEY(c), agent: "payables", job: "P1", outletId: null, level: "L1",
    title: `${b.supplier}: possibly paid twice`, label: "Paid twice?",
    summary: c.kind === "two-transfers" ? `Two bank transfers on one bill, ${rm(c.extra)} more than the bill` : `Bill ${c.number} paid inside two bills`,
    attention: "danger", facts, decider: "the finance person", value: rm(c.extra), amountRm: c.extra,
    actions: [
      { key: "refund", label: "Refund found, all fine", primary: false },
      { key: "claim", label: "Ask the supplier", primary: true },
      { key: "not-twice", label: "Not paid twice" },
    ],
    expiresAt: null, ref: { kind: "invoice", id: b.id },
    payload: c.kind === "two-transfers" ? { kind: c.kind, bill: c.bill.id, extra: c.extra } : { kind: c.kind, first: c.first.id, second: c.second.id, number: c.number },
  };
}

// ─── P2 paid over a warning ────────────────────────────────────────────────
// Office flags a bill it doubts (bank name differs, no delivery received, the
// same reference already paid). Bills get paid with the flag still open and
// nobody marks it read. Yesterday's are listed so each gets a look.

/** Flags that say nothing about the payment (a placeholder replaced by the real bill). */
export const IGNORED_FLAGS = new Set(["SUPERSEDED_PLACEHOLDER"]);
export const FLAG_WORDS: Record<string, string> = {
  DUPLICATE_SUSPECT: "looks like another bill",
  DUPLICATE_PO: "same order as another bill",
  DUPLICATE_PAYMENT_REF: "payment reference used twice",
  REF_MATCHES_PAID_INVOICE: "reference matches a bill already paid",
  AMOUNT_TOLERANCE_MATCH: "amount close to another payment",
  BANK_MISMATCH: "paid to a different account than the supplier's",
  NO_RECEIVING_AT_PAYMENT: "paid with no delivery received",
  NUMBER_FORMAT_MISMATCH: "bill number unlike this supplier's",
  DUE_DATE_BEFORE_ISSUE: "due date before the bill date",
  POP_VERIFIER: "payment slip may belong to another bill",
};

export type FlaggedBill = { id: string; number: string; supplier: string; outlet: string; amount: number; flags: string[] };

export const WARNED_KEY = (day: string) => `payables:warned:${day}`;

/** Bills paid on `day` with open warnings. DUPLICATE_SUSPECT alone is counted, not listed: it fires on most repeat orders. Pure. */
export function warnedProposal(day: string, bills: FlaggedBill[]): Proposal | null {
  const open = bills.map((b) => ({ ...b, flags: b.flags.filter((f) => !IGNORED_FLAGS.has(f)) })).filter((b) => b.flags.length);
  if (!open.length) return null;
  const serious = open.filter((b) => b.flags.some((f) => f !== "DUPLICATE_SUSPECT"));
  const lookalike = open.filter((b) => !serious.includes(b));
  const value = sum(serious.map((b) => b.amount));
  return {
    key: WARNED_KEY(day), agent: "payables", job: "P2", outletId: null, level: "L1",
    title: `Paid over a warning, ${dayWords(day)}`, label: "Warnings",
    summary: serious.length
      ? `${plural(serious.length, "bill")} paid with a warning open, ${rm(value)}`
      : `${plural(lookalike.length, "bill")} paid while marked as looking like another bill`,
    attention: serious.length ? "warn" : "info",
    facts: [
      ...serious.sort((a, b) => b.amount - a.amount).map((b) =>
        `${b.supplier} ${b.number} (${b.outlet}), ${rm(b.amount)}: ${b.flags.map((f) => FLAG_WORDS[f] ?? f.toLowerCase().replace(/_/g, " ")).join("; ")}`),
      ...(lookalike.length ? [`${plural(lookalike.length, "more bill")} only marked "looks like another bill" (${rm(sum(lookalike.map((b) => b.amount)))}); P1 checks those for real double payments`] : []),
    ],
    factsShown: 6, decider: "the finance person", value: rm(value), amountRm: value,
    actions: [{ key: "checked", label: "Checked", primary: true }],
    expiresAt: null,
    payload: { day, serious: serious.map((b) => b.id), lookalike: lookalike.length },
  };
}

// ─── P3 bills still open ───────────────────────────────────────────────────
// Almost no open bill has a due date at Celsius (the date is set when payment
// is raised), so age is read from the bill date. Old open bills are either
// unpaid (a supplier waiting) or paid and never marked (the bank shows it).

export const OLD_BILL_DAYS = 60;

export type OpenBill = {
  id: string; number: string; supplier: string; outlet: string; amount: number;
  issued: string; due: string | null;
  /** an outgoing bank line is already linked: paid, not marked */
  bankLinked: boolean;
  received: boolean;
  /** RM the Buyer found missing from this order's delivery (../links.ts) */
  shortRm?: number;
};

export const OPEN_KEY = (week: string) => `payables:open:${week}`;

export function openProposal(week: string, today: string, bills: OpenBill[]): Proposal | null {
  if (!bills.length) return null;
  const age = (b: OpenBill) => daysBetween(b.issued, today);
  const paidNotMarked = bills.filter((b) => b.bankLinked);
  const overdue = bills.filter((b) => !b.bankLinked && b.due && b.due < today);
  const old = bills.filter((b) => !b.bankLinked && !overdue.includes(b) && age(b) > OLD_BILL_DAYS);
  const noDue = bills.filter((b) => !b.due).length;
  const bySupplier = new Map<string, OpenBill[]>();
  for (const b of old) bySupplier.set(b.supplier, [...(bySupplier.get(b.supplier) ?? []), b]);
  const total = sum(bills.map((b) => b.amount));
  const oldRm = sum(old.map((b) => b.amount));
  return {
    key: OPEN_KEY(week), agent: "payables", job: "P3", outletId: null, level: "L1",
    title: "Bills still open", label: "Open bills",
    summary: `${plural(bills.length, "open bill")}, ${rm(total)}; ${plural(old.length, "bill")} older than ${OLD_BILL_DAYS} days (${rm(oldRm)})`,
    attention: overdue.length || paidNotMarked.length ? "warn" : "info",
    facts: [
      ...paidNotMarked.map((b) => `${b.supplier} ${b.number}, ${rm(b.amount)}: the bank shows it paid, mark it paid`),
      ...bills.filter((b) => b.shortRm && !b.bankLinked).map((b) => `${b.supplier} ${b.number} (${b.outlet}), ${rm(b.amount)}: the Buyer found ${rm(b.shortRm!)} of it never arrived. Ask for a credit note before paying`),
      ...overdue.map((b) => `${b.supplier} ${b.number} (${b.outlet}), ${rm(b.amount)}: was due ${dayWords(b.due!)}`),
      ...[...bySupplier.entries()].sort((a, b) => sum(b[1].map((x) => x.amount)) - sum(a[1].map((x) => x.amount))).map(([s, list]) => {
        const oldest = list.reduce((a, b) => (a.issued < b.issued ? a : b));
        const notReceived = list.filter((b) => !b.received).length;
        return `${s}: ${plural(list.length, "bill")}, ${rm(sum(list.map((b) => b.amount)))}, oldest ${dayWords(oldest.issued)}${notReceived ? `, ${notReceived} with no delivery received` : ""}. Pay, or ask ${s} for a statement and close what was paid`;
      }),
      `${noDue} of ${bills.length} open bills have no due date, so none of them can show as late`,
    ],
    factsShown: 8, decider: "the finance person", value: rm(oldRm), amountRm: oldRm,
    actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: endOfDayMyt(today),
    payload: { paidNotMarked: paidNotMarked.map((b) => b.id), overdue: overdue.map((b) => b.id), old: old.length, oldRm, noDue },
  };
}

// ─── P4 money out with no bill ─────────────────────────────────────────────
// Ingredient and delivery payments that left the bank last week with no bill
// linked: either the bill was never recorded or it is not matched yet. With
// no bill, the payment can't be checked against an order or a delivery.

export type UnbilledLine = { id: string; date: string; description: string; amount: number; category: string; outlet: string | null };

export const NOBILL_KEY = (week: string) => `payables:nobill:${week}`;

export function noBillProposal(week: string, weekLabel: string, lines: UnbilledLine[]): Proposal | null {
  if (!lines.length) return null;
  const total = sum(lines.map((l) => l.amount));
  return {
    key: NOBILL_KEY(week), agent: "payables", job: "P4", outletId: null, level: "L1",
    title: `Payments with no bill, ${weekLabel}`, label: "No bill",
    summary: `${plural(lines.length, "ingredient or delivery payment")} with no bill linked, ${rm(total)}`,
    attention: total >= 1000 ? "warn" : "info",
    facts: lines.sort((a, b) => b.amount - a.amount).map((l) =>
      `${dayWords(l.date)}, ${rm(l.amount)}${l.outlet ? `, ${l.outlet}` : ""}: "${l.description.slice(0, 60)}". Record its bill, or link it to the bill that is there`),
    factsShown: 6, decider: "the finance person", value: rm(total), amountRm: total,
    actions: [{ key: "handled", label: "Done", primary: true }],
    expiresAt: null,
    payload: { lines: lines.map((l) => l.id), total },
  };
}
