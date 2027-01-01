/**
 * What the bank feed says happened to each bill of a payment file. Pure:
 * payment-file-settle.ts reads the feed and writes the result.
 *
 * A transfer is this bill's when it left the same company's account on or after
 * the file's date, for the exact amount, quoting the supplier's invoice number,
 * and no other started bill fits it. Anything less is left for a person.
 */
import { numberKeys, quotesNumber } from "./supplier-payments";

export type BankLine = { id: string; date: string; amount: number; description: string; company: string; billId: string | null };
/** `from` is the earliest day the money could leave; `status` is the bill's own. */
export type FileBill = { billId: string; number: string; cents: number; company: string; from: string; payDate: string; status: string };

export type BillState =
  | { state: "paid" | "waiting" | "unpaid" }
  | { state: "found"; line: BankLine }
  | { state: "missing"; feedTo: string }
  | { state: "returned"; date: string; lineId: string }
  | { state: "unclear" };

const cents = (n: number) => Math.round(n * 100);
const DAY = 86_400_000;
/** "GIRO INWARD RETURN CREDIT M 2601096I851229 IV2604-00133 04INVALID ACC NO" */
const RETURN = /\bRETURN(ED)?\b|\bREVERSAL\b|\bREVERSED\b/i;

/** Each debit that came back, with the credit that returned it. One credit answers one debit. */
export function returnedDebits<T extends Omit<BankLine, "id" | "billId" | "company">>(debits: T[], credits: T[]): Map<T, T> {
  const back = new Map<T, T>();
  for (const c of credits) {
    if (!RETURN.test(c.description)) continue;
    const from = debits
      .filter((d) => !back.has(d) && cents(d.amount) === cents(c.amount) && d.date <= c.date && Date.parse(c.date) - Date.parse(d.date) <= 21 * DAY
        && d.description.split(/[\s*,]+/).some((w) => numberKeys(w).some((k) => k.replace(/\D/g, "").length >= 4 && quotesNumber(k, c.description))))
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    if (from) back.set(from, c);
  }
  return back;
}

/** Two working days after the payment date, when the transfer should be in the feed. */
export function expectedBy(payDate: string): string {
  let t = Date.parse(payDate);
  for (let left = 2; left > 0;) {
    t += DAY;
    if (![0, 6].includes(new Date(t).getUTCDay())) left--;
  }
  return new Date(t).toISOString().slice(0, 10);
}

export function billStates(bills: FileBill[], debits: BankLine[], credits: BankLine[], feedTo: Map<string, string>): Map<string, BillState> {
  const back = returnedDebits(debits, credits);
  // A started bill is linked to no transfer of this file yet: one that is already
  // linked belongs to an earlier try that came back.
  const fits = (b: FileBill, d: BankLine) =>
    d.company === b.company && d.date >= b.from && cents(d.amount) === b.cents && (d.billId === null || (d.billId === b.billId && b.status !== "INITIATED"))
    && numberKeys(b.number).some((k) => quotesNumber(k, d.description));
  const open = bills.filter((b) => b.status === "INITIATED");
  return new Map(bills.map((b): [string, BillState] => {
    const mine = debits.filter((d) => fits(b, d));
    const kept = mine.filter((d) => !back.has(d));
    const last = mine.filter((d) => back.has(d)).sort((x, y) => y.date.localeCompare(x.date))[0];
    if (last && kept.length === 0 && (b.status === "INITIATED" || b.status === "PAID")) return [b.billId, { state: "returned", date: back.get(last)!.date, lineId: last.id }];
    if (b.status === "PAID") return [b.billId, { state: "paid" }];
    if (b.status !== "INITIATED") return [b.billId, { state: "unpaid" }];
    if (kept.length === 1 && open.filter((o) => fits(o, kept[0])).length === 1) return [b.billId, { state: "found", line: kept[0] }];
    if (kept.length > 0) return [b.billId, { state: "unclear" }];
    const to = feedTo.get(b.company);
    return [b.billId, to && to >= expectedBy(b.payDate) ? { state: "missing", feedTo: to } : { state: "waiting" }];
  }));
}
