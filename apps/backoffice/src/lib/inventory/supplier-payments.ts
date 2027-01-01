/**
 * Which supplier bills go into the next bank payment file, and why the others
 * wait. Pure: supplier-payment-data.ts reads the database.
 *
 * Owner's rules (Dec 2026): people don't key supplier payments, the list follows
 * from the bills and the bank feed, and a person may untick bills (2 Jan 2027); the bank feed says what is
 * paid; one transfer per bill, quoting the supplier's own invoice number; no
 * payment without an invoice number and file; each company pays its own bills.
 */
import { aliasInDesc, aliasPhrasesFor } from "@/lib/finance/ap-match-lib";
import { normalizeAccountNumber } from "@/lib/hr/bank-account";
import { missingInvoiceReason } from "./payment-guards";
import { M2U_MAX_ROWS, M2U_MAX_TOTAL_CENTS, M2U_MIN_CENTS, m2uBank, m2uName, m2uReference, m2uText, type M2uPayment } from "./m2u-biz-file";

/** INITIATED is left out: that bill may already be waiting at the bank. */
export const FILE_STATUSES = ["PENDING", "OVERDUE", "DEPOSIT_PAID", "PARTIALLY_PAID"] as const;
/** A feed older than this can't say what is already paid. */
export const FEED_MAX_AGE_DAYS = 3;

export type PayBill = {
  id: string;
  number: string;
  status: string;
  amount: number;
  amountPaid: number;
  depositAmount: number | null;
  /** yyyy-mm-dd */
  issueDate: string;
  dueDate: string | null;
  fileCount: number;
  unverified: boolean;
  hold: string | null;
  company: string | null;
  outlet: string;
  supplier: {
    id: string;
    name: string;
    bankName: string | null;
    accountNumber: string | null;
    accountName: string | null;
    registrationNumber: string | null;
    hold: string | null;
  } | null;
};

/** Any other bill of the same suppliers, to see a number used twice. */
export type OtherBill = { id: string; supplierId: string | null; number: string; status: string };

export type Debit = { date: string; amount: number; description: string; billId: string | null };

export type ReadyPayment = { billId: string; supplier: string; number: string; outlet: string; dueDate: string | null; payment: M2uPayment };
export type HeldBill = { billId: string; supplier: string; number: string; outlet: string; dueDate: string | null; amount: number; reason: string; onHold: boolean };

const fold = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
const cents = (n: number) => Math.round(n * 100);

/** Each supplier number on a bill, folded ("26-1444, 26-1445" → two). */
export function numberKeys(n: string): string[] {
  return n.split(/[,/&;+]|\s+and\s+/i).map(fold).filter((k) => k.replace(/\D/g, "").length >= 3);
}

/** Does the bank's wording quote this folded number? Tolerates dropped signs, prefixes, leading zeros and the 14-character cut. */
export function quotesNumber(key: string, description: string): boolean {
  const digits = key.replace(/\D/g, "").replace(/^0+/, "");
  const words = description.split(/[\s*,/&;]+/).map(fold).filter(Boolean);
  if (words.some((w) => w === key || (w.length === 14 && key.startsWith(w)))) return true;
  if (key.length >= 5 && /[A-Z]/.test(key) && fold(description).includes(key)) return true;
  return words.some((w) => {
    const d = w.replace(/\D/g, "").replace(/^0+/, "");
    if (d.length < 3 || digits.length < 3) return false;
    return d === digits || (digits.length >= 5 && d.endsWith(digits)) || (d.length >= 5 && digits.endsWith(d));
  }) || (digits.length >= 6 && fold(description).includes(digits));
}

const COMMON = new Set(["SDN", "BHD", "BERHAD", "ENTERPRISE", "TRADING", "FOOD", "FOODS", "COFFEE", "CELSIUS", "MARKETING", "MALAYSIA", "RESOURCES", "SERVICES", "SUPPLIES", "SUPPLY", "THE", "AND", "INDUSTRIES", "PRODUCTS", "FARM", "FRESH", "GLOBAL", "PUTRAJAYA", "TAMARIND", "TRANSFER", "PAYMENT", "BANK", "MAYBANK"]);

function namesPayee(s: NonNullable<PayBill["supplier"]>, description: string): boolean {
  const words = new Set(description.toUpperCase().split(/[^A-Z0-9]+/));
  const own = `${s.name} ${s.accountName ?? ""}`.toUpperCase().split(/[^A-Z0-9]+/).filter((t) => t.length >= 3 && !COMMON.has(t));
  return own.some((t) => words.has(t)) || aliasInDesc(aliasPhrasesFor([s.name, s.accountName]), description.toLowerCase());
}

/** What the bank shows for this bill beyond what Office has recorded. Null = nothing. */
function bankSays(b: PayBill, due: number, debits: Debit[], others: OtherBill[]): string | null {
  const s = b.supplier!;
  const keys = numberKeys(b.number);
  const quoting = debits.filter((d) =>
    d.billId === b.id
    || (keys.some((k) => quotesNumber(k, d.description)) && (namesPayee(s, d.description) || cents(d.amount) === cents(b.amount) || cents(d.amount) === due)));
  const seen = quoting.reduce((n, d) => n + d.amount, 0);
  if (seen > b.amountPaid + 0.01) {
    const last = quoting.reduce((a, d) => (d.date > a.date ? d : a));
    return `The bank shows RM${seen.toFixed(2)} already sent for this invoice number, the latest on ${last.date}`;
  }
  // Same supplier, same amount, tied to no bill. One that quotes another of their bills is that
  // bill's, unless the bank shows it twice: the second was probably meant for a different bill.
  const loose = debits.find((d) => {
    if (d.billId || d.date < b.issueDate || cents(d.amount) !== due || !namesPayee(s, d.description)) return false;
    const named = others.find((o) => o.id !== b.id && o.supplierId === s.id && numberKeys(o.number).some((k) => quotesNumber(k, d.description)));
    return !named || debits.some((e) => e !== d && cents(e.amount) === due && numberKeys(named.number).some((k) => quotesNumber(k, e.description)) && namesPayee(s, e.description));
  });
  return loose ? `The bank shows RM${loose.amount.toFixed(2)} sent to this supplier on ${loose.date} that fits no other bill. Check it was not for this one` : null;
}

/** First leg of a deposit bill is the deposit, due straight away; otherwise what is left. */
function amountDue(b: PayBill): { cents: number; deposit: boolean } {
  const deposit = b.amountPaid <= 0 && b.depositAmount !== null && b.depositAmount > 0 && b.depositAmount < b.amount;
  return { cents: cents(deposit ? b.depositAmount! : b.amount - b.amountPaid), deposit };
}

function holdReason(b: PayBill, due: { cents: number; deposit: boolean }, debits: Debit[], others: OtherBill[]): string | null {
  if (b.hold) return `On hold: ${b.hold}`;
  const s = b.supplier;
  if (!s) return "No saved supplier on this bill";
  if (s.hold) return `Supplier on hold: ${s.hold}`;
  if (!b.company) return `${b.outlet} has no company set, so the paying account is not known`;
  const missing = missingInvoiceReason({ paymentType: "SUPPLIER", invoiceNumber: b.number, dueDate: b.dueDate, photoCount: b.fileCount });
  if (missing === "NO_NUMBER") return "Waiting for the supplier's invoice number";
  if (missing === "NO_DOCUMENT") return "No invoice file attached";
  if (b.unverified) return "Read by the system and not checked by a person yet";
  if (!b.dueDate && !due.deposit) return "No due date";
  if (due.cents < M2U_MIN_CENTS) return "Nothing left to pay, or under RM1";
  const keys = numberKeys(b.number);
  const twin = others.find((o) => o.id !== b.id && o.supplierId === s.id && o.status !== "DRAFT" && numberKeys(o.number).some((k) => keys.includes(k)));
  if (twin) return `The same invoice number is on another bill of this supplier (${twin.number})`;
  const paid = bankSays(b, due.cents, debits, others);
  if (paid) return paid;
  if (!m2uReference(b.number)) return "The invoice number is too long for the bank's 20-character reference";
  const bank = m2uBank(s.bankName);
  if (!bank) return s.bankName ? `${s.bankName} is not on Maybank's bank list` : "Supplier has no bank details";
  const account = normalizeAccountNumber(s.accountNumber);
  if (!account || account.length < 5 || account.length > 20) return "Supplier's account number is missing or not valid";
  if (bank === "MAYBANK" && account.length !== 12) return `Maybank accounts have 12 digits, this one has ${account.length}`;
  if (!m2uName(s.accountName)) return "Supplier has no account name";
  const reg = fold(s.registrationNumber ?? "");
  if (bank === "MAYBANK" && !reg) return "Maybank needs this supplier's registration number";
  if (reg.length > 20) return "Supplier's registration number is not valid";
  return null;
}

/**
 * One company's next file. `payDate` is yyyy-mm-dd; bills due after it are not
 * looked at. Earliest due first; what doesn't fit the bank's limits is `later`.
 */
export function selectPayments(bills: PayBill[], others: OtherBill[], debits: Debit[], payDate: string) {
  const ready: ReadyPayment[] = [];
  const held: HeldBill[] = [];
  const later: ReadyPayment[] = [];
  const sorted = [...bills].sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? "") || a.number.localeCompare(b.number) || a.id.localeCompare(b.id));
  let total = 0;
  for (const b of sorted) {
    if (!(FILE_STATUSES as readonly string[]).includes(b.status)) continue;
    const due = amountDue(b);
    if (b.dueDate && b.dueDate > payDate && !due.deposit) continue;
    const row = { billId: b.id, supplier: b.supplier?.name ?? "No supplier", number: b.number, outlet: b.outlet, dueDate: b.dueDate };
    const reason = holdReason(b, due, debits, others);
    if (reason) {
      held.push({ ...row, amount: due.cents / 100, reason, onHold: !!b.hold });
      continue;
    }
    const s = b.supplier!;
    const bank = m2uBank(s.bankName)!;
    const payment: M2uPayment = {
      name: m2uName(s.accountName),
      bank,
      account: normalizeAccountNumber(s.accountNumber)!,
      registrationNumber: bank === "MAYBANK" ? fold(s.registrationNumber!) : null,
      cents: due.cents,
      reference: m2uReference(b.number)!,
      description: m2uText(b.outlet, 40) || "Supplier payment",
    };
    if (ready.length >= M2U_MAX_ROWS || total + due.cents > M2U_MAX_TOTAL_CENTS) later.push({ ...row, payment });
    else {
      total += due.cents;
      ready.push({ ...row, payment });
    }
  }
  return { ready, held, later, totalCents: total };
}

/** One payment as the person saw it, so a file never pays another amount or account. */
export const paymentKey = (r: ReadyPayment) => `${r.billId}:${r.payment.cents}:${r.payment.bank}:${r.payment.account}`;

/** The ticked payments, or null when one of them is not payable as it was shown. */
export function chosenPayments(ready: ReadyPayment[], keys: string[]): ReadyPayment[] | null {
  const wanted = new Set(keys);
  const chosen = ready.filter((r) => wanted.has(paymentKey(r)));
  return chosen.length > 0 && chosen.length === wanted.size ? chosen : null;
}

/** Why the bank feed can't be trusted for this company today, or null. */
export function feedProblem(lastLine: string | null, today: string): string | null {
  if (!lastLine) return "There is no bank feed for this company's account, so Office can't tell what is already paid";
  const age = Math.round((Date.parse(today) - Date.parse(lastLine)) / 86_400_000);
  return age > FEED_MAX_AGE_DAYS ? `The bank feed for this company stops at ${lastLine}. Upload the newest statement first, so nothing is paid twice` : null;
}
