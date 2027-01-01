/**
 * Maybank2u Biz bulk payment file: the bank's "Payment_Template.xlsx" saved as
 * .csv, which is what the bank takes. This file knows the bank's layout and
 * limits and nothing about our bills, so another format (Maybank2E) can sit
 * beside it. The limits are the ones in the template's own cell checks.
 */

export const M2U_MAX_ROWS = 100;
export const M2U_MAX_TOTAL_CENTS = 25_000_000; // RM250,000 a file
export const M2U_MIN_CENTS = 100; // RM1 a payment
export const M2U_MAX_DAYS_AHEAD = 90;

/** Our spelling of a bank → the exact words in the template's bank list. First match wins. */
const BANKS: [RegExp, string][] = [
  [/maybank|malayan banking/, "MAYBANK"],
  [/affin/, "AFFIN"],
  [/agro/, "AGRO"],
  [/alliance/, "ALLIANCE"],
  [/am ?bank/, "AMBANK"],
  [/al ?rajhi/, "ALRAJHI"],
  [/bank islam|bimb/, "BANK ISLAM"],
  [/rakyat/, "BANK RAKYAT"],
  [/muamalat/, "MUAMALAT"],
  [/bsn|simpanan nasional/, "BSN"],
  [/cimb/, "CIMB"],
  [/citi/, "CITIBANK"],
  [/hong leong/, "HONG LEONG"],
  [/hsbc/, "HSBC"],
  [/kuwait/, "KUWAIT FH"],
  [/mbsb/, "MBSB BANK BERHAD"],
  [/ocbc/, "OCBC"],
  [/public bank/, "PUBLIC BANK"],
  [/rhb/, "RHB"],
  [/ryt/, "RYT BANK"],
  [/standard chartered/, "STANDARD CHARTERED"],
  [/uob|united overseas/, "UOB"],
];

export function m2uBank(bankName: string | null | undefined): string | null {
  const n = (bankName ?? "").toLowerCase();
  return BANKS.find(([re]) => re.test(n))?.[1] ?? null;
}

/** Letters and spaces only, 40 at most: the template refuses "&", "." and digits. */
export function m2uName(name: string | null | undefined): string {
  return (name ?? "").toUpperCase().replace(/&/g, " AND ").replace(/['’.]/g, "").replace(/[^A-Z]+/g, " ").trim().slice(0, 40).trim();
}

/** Letters, digits and spaces only. */
export function m2uText(s: string, max: number): string {
  return s.replace(/[^A-Za-z0-9]+/g, " ").trim().slice(0, max).trim();
}

/**
 * The supplier's invoice number as the bank can carry it: no signs, 20 at most.
 * Single transfers have been cut at 14 characters, so an all-digit number that
 * is longer loses its leading zeros. Several numbers on one bill are kept apart
 * by a space. Null when it cannot fit: a cut number would not match the bill.
 */
export function m2uReference(invoiceNumber: string): string | null {
  const parts = invoiceNumber
    .split(/[,/&;+]|\s+and\s+/i)
    .map((p) => p.replace(/[^A-Za-z0-9]/g, "").toUpperCase())
    .map((p) => (/^\d{15,}$/.test(p) ? p.replace(/^0+/, "") : p))
    .filter(Boolean);
  const ref = parts.join(" ");
  return ref && ref.length <= 20 ? ref : null;
}

export type M2uPayment = {
  name: string;
  bank: string;
  account: string;
  /** Business registration number. The template demands it for Maybank accounts. */
  registrationNumber: string | null;
  cents: number;
  reference: string;
  description: string;
};

export type M2uFile = {
  /** yyyy-mm-dd */
  payDate: string;
  reference: string;
  description: string;
  payments: M2uPayment[];
};

/** What the bank's template would refuse, in words. Empty = fits. */
export function m2uProblems(f: M2uFile, today: string): string[] {
  const out: string[] = [];
  const last = new Date(Date.parse(today) + M2U_MAX_DAYS_AHEAD * 86_400_000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.payDate) || f.payDate < today || f.payDate > last) out.push("The payment date must be today or within 90 days");
  if (!/^[A-Za-z0-9 ]{1,14}$/.test(f.reference)) out.push("The file reference is not valid");
  if (!/^[A-Za-z0-9 ]{1,20}$/.test(f.description)) out.push("The file description is not valid");
  if (f.payments.length === 0) out.push("There is nothing to pay");
  if (f.payments.length > M2U_MAX_ROWS) out.push(`More than ${M2U_MAX_ROWS} payments`);
  if (f.payments.reduce((n, p) => n + p.cents, 0) > M2U_MAX_TOTAL_CENTS) out.push("More than RM250,000 in one file");
  for (const p of f.payments) {
    const who = p.name || p.reference;
    if (!/^[A-Z ]{1,40}$/.test(p.name)) out.push(`${who}: account name is not valid`);
    if (!BANKS.some(([, b]) => b === p.bank)) out.push(`${who}: bank is not on Maybank's list`);
    if (!(p.bank === "MAYBANK" ? /^\d{12}$/ : /^\d{5,20}$/).test(p.account)) out.push(`${who}: account number is not valid`);
    if (p.bank === "MAYBANK" && !p.registrationNumber) out.push(`${who}: registration number is missing`);
    if (p.registrationNumber !== null && !/^[A-Za-z0-9]{1,20}$/.test(p.registrationNumber)) out.push(`${who}: registration number is not valid`);
    if (!Number.isInteger(p.cents) || p.cents < M2U_MIN_CENTS) out.push(`${who}: amount is under RM1`);
    if (!/^[A-Za-z0-9 ]{1,20}$/.test(p.reference)) out.push(`${who}: payment reference is not valid`);
    if (!/^[A-Za-z0-9 ]{1,40}$/.test(p.description)) out.push(`${who}: payment description is not valid`);
  }
  return out;
}

/** The file's text. Nine columns on every row, as the template saves; the ninth is the template's own and stays empty. */
export function m2uCsv(f: M2uFile): string {
  const row = (...cells: string[]) => [...cells, ...Array<string>(9 - cells.length).fill("")].join(",");
  const [y, m, d] = f.payDate.split("-");
  return [
    row(),
    row("Employer Info :"),
    row("Crediting Date (eg. dd/MM/yyyy)", `${d}/${m}/${y}`, "", "Please save this template to .csv (comma delimited) file before uploading the file via M2U Biz"),
    row("Payment Reference", f.reference),
    row("Payment Description", f.description),
    row("Bulk Payment Type", "Other Bulk Payment"),
    row(),
    row("Beneficiary Name", "Beneficiary Bank", "Beneficiary Account No", "ID Type", "ID Number", "Payment Amount", "Payment Reference", "Payment Description"),
    ...f.payments.map((p) =>
      row(p.name, p.bank, p.account, p.registrationNumber ? "BRN" : "", p.registrationNumber ?? "", (p.cents / 100).toFixed(2), p.reference, p.description)),
    "",
  ].join("\r\n");
}
