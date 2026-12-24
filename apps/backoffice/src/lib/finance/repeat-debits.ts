// Repeat-debit detector — finds supplier payments that left the bank twice.
//
// Why: the Dec 2026 audit found 76 bills/claims paid twice in 2026
// (RM16,958.87). The largest group (15 bills, RM5.4k) were sent twice in
// Maybank minutes apart while the app showed ONE payment: the first transfer
// got linked to the invoice, the second sat in the unmatched-outflow pile.
// proposeApMatches() can't see that pattern — a PAID invoice that already has
// a linked line is excluded from matching, so the twin transfer is never
// compared against it. Others were paid again weeks later, or from a second
// account (outlet + HQ), with the same result.
//
// This compares bank DEBITS with each other, not with invoices: two outflows
// of the same amount to the same payee inside a window, where they are NOT
// each linked to a different invoice (two invoices of the same amount — a
// weekly standing order — are legitimate and stay silent).
//
// Pure: callers fetch the lines; findRepeatDebits decides.

const DAY = 86_400_000;

export const REPEAT_WINDOW_DAYS = 45;
/** Below this a repeat is noise (parking, small top-ups). */
export const REPEAT_MIN_AMOUNT = 20;

export type DebitLine = {
  id: string;
  txnDate: Date;
  amount: number;
  description: string;
  reference?: string | null;
  account?: string | null;
  apInvoiceId?: string | null;
};

export type RepeatDebit = {
  first: { id: string; date: string; account: string | null; desc: string; apInvoiceId: string | null };
  second: { id: string; date: string; account: string | null; desc: string; apInvoiceId: string | null };
  amount: number;
  payeeKey: string;
  daysApart: number;
  /** high = same day (almost always a double send); review = later repeat. */
  severity: "high" | "review";
  reason: string;
};

// Words in Maybank narrations that say nothing about who was paid.
const STOP = new Set([
  "ibg", "duitnow", "transfer", "trf", "fund", "funds", "payment", "pymt", "pay", "paid",
  "inv", "invoice", "bill", "ref", "sdn", "bhd", "enterprise", "ent", "trading", "plt",
  "the", "and", "for", "from", "celsius", "coffee", "maybank", "m2u", "instant", "giro",
  "interbank", "online", "mbb", "cimb", "public", "rhb", "hong", "leong", "bank", "berhad",
  "malaysia", "claim", "debit", "credit", "acct", "account", "jompay", "qr",
]);

/** Payee tokens from a bank narration: letters only, ≥3 chars, no stop words. */
export function payeeTokens(desc: string | null | undefined): string[] {
  return [
    ...new Set(
      (desc ?? "")
        .toLowerCase()
        .replace(/[^a-z ]+/g, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 3 && !STOP.has(t)),
    ),
  ];
}

/** Same payee: share a distinctive token (≥5 chars) or at least two tokens. */
export function samePayee(a: string[], b: string[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const bs = new Set(b);
  const shared = a.filter((t) => bs.has(t));
  return shared.length >= 2 || shared.some((t) => t.length >= 5);
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const cents = (n: number) => Math.round(n * 100);

export function findRepeatDebits(
  lines: DebitLine[],
  opts: { windowDays?: number; minAmount?: number } = {},
): RepeatDebit[] {
  const windowMs = (opts.windowDays ?? REPEAT_WINDOW_DAYS) * DAY;
  const minAmount = opts.minAmount ?? REPEAT_MIN_AMOUNT;

  const byAmount = new Map<number, DebitLine[]>();
  for (const l of lines) {
    if (!(l.amount >= minAmount)) continue;
    const k = cents(l.amount);
    (byAmount.get(k) ?? byAmount.set(k, []).get(k)!).push(l);
  }

  const out: RepeatDebit[] = [];
  const paired = new Set<string>();
  for (const group of byAmount.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.txnDate.getTime() - b.txnDate.getTime() || a.id.localeCompare(b.id));
    const toks = group.map((l) => payeeTokens(l.description));
    for (let j = 1; j < group.length; j++) {
      const second = group[j];
      if (paired.has(second.id)) continue;
      // Nearest earlier unpaired twin, so A,A,A pairs as (1,2) then (2,3)-style chains don't double count.
      for (let i = j - 1; i >= 0; i--) {
        const first = group[i];
        const gap = second.txnDate.getTime() - first.txnDate.getTime();
        if (gap > windowMs) break;
        if (paired.has(first.id) && paired.has(second.id)) continue;
        if (!samePayee(toks[i], toks[j])) continue;
        // Two different invoices of the same amount = a standing order, not a repeat.
        if (first.apInvoiceId && second.apInvoiceId && first.apInvoiceId !== second.apInvoiceId) continue;
        // Same bank reference = the same line imported twice, not two payments.
        if (first.reference && second.reference && first.reference === second.reference) continue;
        const daysApart = Math.round(gap / DAY);
        const sameDay = ymd(first.txnDate) === ymd(second.txnDate);
        const twoAccounts = !!first.account && !!second.account && first.account !== second.account;
        const why = [
          sameDay ? "same day" : `${daysApart} day${daysApart === 1 ? "" : "s"} apart`,
          twoAccounts ? "from two accounts" : null,
          first.apInvoiceId && first.apInvoiceId === second.apInvoiceId ? "both linked to the same invoice" : null,
          first.apInvoiceId && !second.apInvoiceId ? "first is linked to an invoice, second to nothing" : null,
        ].filter(Boolean).join(", ");
        const side = (l: DebitLine) => ({
          id: l.id, date: ymd(l.txnDate), account: l.account ?? null,
          desc: l.description.replace(/\s+/g, " ").slice(0, 80), apInvoiceId: l.apInvoiceId ?? null,
        });
        out.push({
          first: side(first), second: side(second),
          amount: Math.round(second.amount * 100) / 100,
          payeeKey: toks[j].slice(0, 3).join(" "),
          daysApart, severity: sameDay ? "high" : "review", reason: why,
        });
        paired.add(first.id);
        paired.add(second.id);
        break;
      }
    }
  }
  return out.sort((a, b) => (a.severity === b.severity ? b.amount - a.amount : a.severity === "high" ? -1 : 1));
}

/** Plain-text Telegram digest (HTML parse mode, like the other finance agents). */
export function formatRepeatDebitAlert(rows: RepeatDebit[]): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const lines = [
    `<b>Possible double payment${rows.length === 1 ? "" : "s"}</b> — ${rows.length} to check, RM${total.toFixed(2)}`,
    "",
    ...rows.slice(0, 15).map((r) => {
      const acct = (a: string | null) => (a ? ` ${esc(a)}` : "");
      return `${r.severity === "high" ? "🔴" : "🟠"} RM${r.amount.toFixed(2)} ${esc(r.payeeKey || "?")}: ${r.first.date}${acct(r.first.account)} and ${r.second.date}${acct(r.second.account)} (${esc(r.reason)})`;
    }),
  ];
  if (rows.length > 15) lines.push(`…and ${rows.length - 15} more on Finance › Recon.`);
  lines.push("", "If it's a real double payment, ask the supplier for a refund or credit note before paying their next bill.");
  return lines.join("\n");
}
