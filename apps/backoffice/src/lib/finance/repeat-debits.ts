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
/** A refund this long after the second payment still counts as settling it. */
export const REFUND_WINDOW_DAYS = 60;

export type DebitLine = {
  id: string;
  txnDate: Date;
  amount: number;
  description: string;
  reference?: string | null;
  account?: string | null;
  apInvoiceId?: string | null;
  /** Number of the invoice the line is linked to, when linked. */
  apInvoiceNumber?: string | null;
};

export type CreditLine = { id: string; txnDate: Date; amount: number; description: string };

export type RepeatDebit = {
  first: { id: string; date: string; account: string | null; desc: string; apInvoiceId: string | null };
  second: { id: string; date: string; account: string | null; desc: string; apInvoiceId: string | null };
  amount: number;
  payeeKey: string;
  daysApart: number;
  /** high = same day (almost always a double send); review = later repeat. */
  severity: "high" | "review";
  reason: string;
  /** A credit of the same amount from the same payee came back afterwards. */
  refunded: { date: string; id: string } | null;
};

// Words in Maybank narrations that say nothing about who was paid — including
// our own outlet names, which appear on every transfer an outlet sends and
// made any two same-amount payments from one outlet look like the same payee.
const STOP = new Set([
  "ibg", "duitnow", "transfer", "trf", "fund", "funds", "payment", "pymt", "pay", "paid",
  "inv", "invoice", "bill", "ref", "sdn", "bhd", "enterprise", "ent", "trading", "plt",
  "the", "and", "for", "from", "celsius", "coffee", "celsiuscoffee", "maybank", "m2u", "instant", "giro",
  "interbank", "online", "mbb", "cimb", "public", "rhb", "hong", "leong", "bank", "berhad",
  "malaysia", "claim", "debit", "credit", "acct", "account", "jompay", "qr",
  "putrajaya", "conezion", "tamarind", "square", "shah", "alam", "nilai", "ioi", "city", "mall", "hq",
  "sal", "salary", "gaji", "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "sept",
  "oct", "nov", "dec", "outlet", "cafe", "kopi", "staff", "ptj", "tsq", "sha",
  "part", "time", "parttime", "timer", "week", "minggu", "allowance", "elaun", "wages", "upah",
  // Malay name particles and common first names: two staff called "Muhammad
  // bin ..." otherwise share two words and look like one payee.
  "bin", "binti", "bte", "muhammad", "mohd", "muhd", "mohamad", "mohammad", "nur", "nurul", "siti",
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

/**
 * A weak match: the two narrations share just one name and each also carries a
 * name the other lacks ("NURUL AIN" vs "NURUL HUDA"). That is usually two
 * people with the same first name, so it only counts with other evidence.
 */
export function weakPayeeMatch(a: string[], b: string[]): boolean {
  const bs = new Set(b), as = new Set(a);
  const shared = a.filter((t) => bs.has(t));
  return shared.length === 1 && a.some((t) => !bs.has(t)) && b.some((t) => !as.has(t));
}

/** "W35", "WK 42", "week 3": pay for a given week. */
const weekLabel = (desc: string) => desc.match(/\b(?:w|wk|week|minggu)\s*(\d{1,2})\b/i)?.[1] ?? null;

/** "1/2", "2/2": instalments of one bill (deposit + balance), not a repeat. */
const instalment = (desc: string) => desc.match(/\b(\d)\s*\/\s*(\d)\b/)?.slice(1).join("/") ?? null;

/**
 * Invoice-like references quoted in a narration, compared whole: the digits of
 * each word that carries 4+ digits, leading zeros KEPT ("IV-02008" → "02008",
 * "365IN2605-0114" → "36526050114", "1-13058" → "113058"). Calendar dates
 * written as yyyymmdd are skipped.
 */
export function narrationRefs(desc: string | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const word of (desc ?? "").split(/[\s,;]+/)) {
    // Pay-week labels ("W35/26", "Week10/26") are not invoices.
    if (/^(w|wk|week|minggu)\d/i.test(word)) continue;
    const digits = word.replace(/\D/g, "");
    if (digits.length < 4) continue;
    if (/^20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(digits)) continue;
    out.add(digits);
  }
  return out;
}

const REFUND_WORDS = /refund|overpa|over pa|reversal|reverse|rebate|returned|\bcn\d*\b|credit note|wrong (acc|trf|transfer)|balik/i;
/** A credit that reads as money coming back (not a sale, not a transfer in). */
export function isRefundCredit(desc: string | null | undefined): boolean {
  return REFUND_WORDS.test(desc ?? "");
}

const isPlaceholder = (n: string | null | undefined) => !!n && /^grni/i.test(n.trim());
const invKey = (n: string | null | undefined) =>
  (n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "").replace(/^([a-z0-9]*\d)[a-z]$/, "$1");

/**
 * Two linked invoices are really ONE bill when either is a GRNI placeholder
 * or their numbers differ only by punctuation / a re-claim letter. The audit
 * missed 9 same-day doubles because the second transfer was linked to such a
 * copy and looked like a different invoice.
 */
export function sameBill(a: DebitLine, b: DebitLine): boolean {
  if (!a.apInvoiceId || !b.apInvoiceId) return true;
  if (a.apInvoiceId === b.apInvoiceId) return true;
  if (isPlaceholder(a.apInvoiceNumber) || isPlaceholder(b.apInvoiceNumber)) return true;
  const ka = invKey(a.apInvoiceNumber), kb = invKey(b.apInvoiceNumber);
  return ka !== "" && ka === kb;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const cents = (n: number) => Math.round(n * 100);

export function findRepeatDebits(
  lines: DebitLine[],
  opts: { windowDays?: number; minAmount?: number; credits?: CreditLine[] } = {},
): RepeatDebit[] {
  const windowMs = (opts.windowDays ?? REPEAT_WINDOW_DAYS) * DAY;
  const minAmount = opts.minAmount ?? REPEAT_MIN_AMOUNT;

  const byAmount = new Map<number, DebitLine[]>();
  for (const l of lines) {
    if (!(l.amount >= minAmount)) continue;
    const k = cents(l.amount);
    (byAmount.get(k) ?? byAmount.set(k, []).get(k)!).push(l);
  }
  // Only credits that read as money coming back — customer DuitNow/QR sales
  // carry people's names and would otherwise "refund" a staff pair.
  const refundCredits = (opts.credits ?? []).filter((c) => isRefundCredit(c.description));
  // A supplier may refund several overpayments in one lump (Country Bread
  // returned 4 × RM806 as RM3,224), so accept 1–4 times the amount.
  const refundCandidates = (amountKey: number) =>
    refundCredits.filter((c) => {
      const k = cents(c.amount);
      return k >= amountKey && k % amountKey === 0 && k / amountKey <= 4;
    });
  // How many overpayments of this size each credit can still cover.
  const creditLeft = new Map<string, number>();

  // A number that turns up in 3+ different months is an account or customer
  // number (TT Dotcom, TM, Air Selangor), not an invoice: ignore it.
  // An invoice paid as deposit + balances shows up on several days in a few
  // weeks; an account number shows up month after month. So count months.
  const refMonths = new Map<string, Set<string>>();
  for (const l of lines) {
    for (const r of narrationRefs(l.description)) {
      (refMonths.get(r) ?? refMonths.set(r, new Set()).get(r)!).add(ymd(l.txnDate).slice(0, 7));
    }
  }
  const invoiceRefs = (desc: string) =>
    new Set([...narrationRefs(desc)].filter((r) => (refMonths.get(r)?.size ?? 0) < 3));

  const out: RepeatDebit[] = [];
  const paired = new Set<string>();
  for (const [amountKey, group] of byAmount) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.txnDate.getTime() - b.txnDate.getTime() || a.id.localeCompare(b.id));
    const toks = group.map((l) => payeeTokens(l.description));
    const refs = group.map((l) => invoiceRefs(l.description));

    // Standing orders: the same payee paid this amount on 3+ different days
    // (rent, weekly bread). Only a same-day repeat is suspicious there.
    const recurring = new Set<number>();
    for (let i = 0; i < group.length; i++) {
      const days = new Set([ymd(group[i].txnDate)]);
      for (let j = 0; j < group.length; j++) if (j !== i && samePayee(toks[i], toks[j])) days.add(ymd(group[j].txnDate));
      if (days.size >= 3) recurring.add(i);
    }

    for (let j = 1; j < group.length; j++) {
      const second = group[j];
      if (paired.has(second.id)) continue;
      for (let i = j - 1; i >= 0; i--) {
        const first = group[i];
        const gap = second.txnDate.getTime() - first.txnDate.getTime();
        if (gap > windowMs) break;
        if (paired.has(first.id)) continue;
        if (!samePayee(toks[i], toks[j])) continue;
        const sameDay = ymd(first.txnDate) === ymd(second.txnDate);
        // Both narrations quote the same invoice: the same bill, whatever the
        // app links say (the 2nd transfer is often linked to the wrong invoice)
        // and even for a payee we pay regularly.
        const sharedRef = [...refs[i]].some((r) => refs[j].has(r));
        const sameInvoice = !!first.apInvoiceId && first.apInvoiceId === second.apInvoiceId;
        if (weakPayeeMatch(toks[i], toks[j]) && !sharedRef && !sameInvoice) continue;
        const ia = instalment(first.description), ib = instalment(second.description);
        if (ia && ib && ia !== ib) continue;
        const wa = weekLabel(first.description), wb = weekLabel(second.description);
        if (wa && wb && wa !== wb) continue;
        if (!sharedRef) {
          if (!sameDay && (recurring.has(i) || recurring.has(j))) continue;
          // Each narration quotes its own, different invoice → two bills.
          if (refs[i].size > 0 && refs[j].size > 0) continue;
          // Linked to two genuinely different invoices → two bills.
          if (!sameBill(first, second)) continue;
        }
        // Same bank reference = the same line imported twice, not two payments.
        if (first.reference && second.reference && first.reference === second.reference) continue;

        const daysApart = Math.round(gap / DAY);
        const twoAccounts = !!first.account && !!second.account && first.account !== second.account;
        // Was it paid back? A credit of the same amount from the same payee after the second debit.
        let refunded: RepeatDebit["refunded"] = null;
        for (const c of refundCandidates(amountKey)) {
          const left = creditLeft.get(c.id) ?? cents(c.amount) / amountKey;
          if (left < 1) continue;
          const dt = c.txnDate.getTime() - second.txnDate.getTime();
          if (dt < 0 || dt > REFUND_WINDOW_DAYS * DAY) continue;
          if (!samePayee(payeeTokens(c.description), toks[j])) continue;
          refunded = { date: ymd(c.txnDate), id: c.id };
          creditLeft.set(c.id, left - 1);
          break;
        }
        const why = [
          sameDay ? "same day" : `${daysApart} day${daysApart === 1 ? "" : "s"} apart`,
          twoAccounts ? "from two accounts" : null,
          first.apInvoiceId && second.apInvoiceId ? "both linked to the same bill" : null,
          first.apInvoiceId && !second.apInvoiceId ? "first is linked to a bill, second to nothing" : null,
          refunded ? `refunded ${refunded.date}` : null,
        ].filter(Boolean).join(", ");
        const side = (l: DebitLine) => ({
          id: l.id, date: ymd(l.txnDate), account: l.account ?? null,
          desc: l.description.replace(/\s+/g, " ").slice(0, 80), apInvoiceId: l.apInvoiceId ?? null,
        });
        out.push({
          first: side(first), second: side(second),
          amount: Math.round(second.amount * 100) / 100,
          payeeKey: toks[j].slice(0, 3).join(" "),
          daysApart, severity: sameDay ? "high" : "review", reason: why, refunded,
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
export function formatRepeatDebitAlert(all: RepeatDebit[]): string {
  const rows = all.filter((r) => !r.refunded);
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
