// Duplicate-invoice guard — the one check every invoice-creating path calls.
//
// Why: the per-supplier @@unique(supplierId, invoiceNumber) only catches an
// exact repeat. In production the same bill was paid twice under "12427" /
// "12427a", "26-0644" / "260644", "A-9O6…" / "A9O6…", and under different
// numbers but identical supplier+amount days apart. This module normalises the
// number (case, punctuation, a single trailing re-claim letter) and also looks
// for a same-supplier same-amount invoice inside a window, so a second entry
// is refused with 409 DUPLICATE_INVOICE unless the caller explicitly overrides
// (the UI shows the match and asks "record anyway?").
//
// Read-only helper: it never writes. Callers decide what to do with `match`.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const DUPLICATE_WINDOW_DAYS = 14;

/** Supplier.supplierCode of the shared "Ad-hoc Purchase" record. */
export const ADHOC_SUPPLIER_CODE = "ADHOC";

/** Matches that refuse the write; everything else is advisory (flag only). */
export const BLOCKING_REASONS = new Set(["same_number", "suffix_variant"]);

/** Canonical form for comparing invoice numbers across sloppy re-keying. */
export function normalizeInvoiceNumber(n: string | null | undefined): string {
  if (!n) return "";
  return n.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Strip ONE trailing letter when the rest is numeric-heavy ("12427a" → "12427",
 * "731175A" → "731175"). Returns null when there is nothing to strip, so the
 * caller can tell a suffix variant from an exact repeat.
 */
export function stripReclaimSuffix(normalized: string): string | null {
  const m = /^([a-z0-9]*\d)([a-z])$/.exec(normalized);
  return m ? m[1] : null;
}

/** Payee name reduced to letters, without company-form noise ("Elite Pac Sdn Bhd" → "elitepac"). */
export function normalizeVendorName(n: string | null | undefined): string {
  if (!n) return "";
  return n.toLowerCase().replace(/[^a-z]/g, "").replace(/(sdnbhd|enterprise|trading|plt)/g, "");
}

export type DuplicateMatch = {
  invoiceId: string;
  invoiceNumber: string;
  status: string;
  amount: number;
  issueDate: string;
  reason: "same_number" | "suffix_variant" | "same_amount_window";
};

export type DedupeInput = {
  supplierId?: string | null;
  invoiceNumber?: string | null;
  amount?: number | null;
  issueDate?: Date | null;
  /**
   * Free-text payee for a one-off vendor with no Supplier record. Used only
   * when supplierId is missing, so an ad-hoc bill is still compared against
   * bills for the same name (Elite Pac IV-00395 was paid twice in Dec 2026:
   * once keyed as an ad-hoc request, once under the Elite Pac supplier).
   */
  vendorName?: string | null;
  /** When editing, ignore the row being edited. */
  excludeInvoiceId?: string | null;
};

/**
 * Find an existing invoice for the same supplier that is probably the same
 * bill. Supplier is resolved from Invoice.supplierId OR the linked order's
 * supplier, because historical rows only carry one of the two.
 */
export async function findDuplicateInvoice(input: DedupeInput): Promise<DuplicateMatch | null> {
  let supplierId = input.supplierId ?? null;
  // The shared "Ad-hoc Purchase" supplier (code ADHOC) says nothing about who
  // was paid — comparing on it would match every ad-hoc bill. Treat it as no
  // supplier and fall back to the payee name / invoice number.
  if (supplierId) {
    const sup = await prisma.supplier.findUnique({ where: { id: supplierId }, select: { supplierCode: true } });
    if (sup?.supplierCode === ADHOC_SUPPLIER_CODE) supplierId = null;
  }
  const vendorKey = normalizeVendorName(input.vendorName);

  const norm = normalizeInvoiceNumber(input.invoiceNumber);
  const stem = stripReclaimSuffix(norm);
  // Nothing to compare on: no real supplier, no usable payee name, no number.
  if (!supplierId && vendorKey.length < 4 && !norm) return null;
  const amount = input.amount != null && Number.isFinite(input.amount) ? Number(input.amount) : null;
  const around = input.issueDate ?? new Date();
  const from = new Date(around.getTime() - DUPLICATE_WINDOW_DAYS * 86_400_000);
  const to = new Date(around.getTime() + DUPLICATE_WINDOW_DAYS * 86_400_000);

  const rows = await prisma.$queryRaw<
    Array<{ id: string; invoiceNumber: string; status: string; amount: number; issueDate: Date; norm: string }>
  >`
    WITH cand AS (
      SELECT i.id, i."invoiceNumber", i.status::text AS status, i.amount, i."issueDate",
             lower(regexp_replace(i."invoiceNumber", '[^A-Za-z0-9]', '', 'g')) AS norm,
             COALESCE(i."supplierId", o."supplierId") AS sid,
             (COALESCE(i."supplierId", o."supplierId") IS NULL OR s."supplierCode" = ${ADHOC_SUPPLIER_CODE}) AS adhoc,
             regexp_replace(regexp_replace(lower(COALESCE(s.name, '')), '[^a-z]', '', 'g'), '(sdnbhd|enterprise|trading|plt)', '', 'g') AS sname,
             regexp_replace(regexp_replace(lower(COALESCE(i."vendorName", '')), '[^a-z]', '', 'g'), '(sdnbhd|enterprise|trading|plt)', '', 'g') AS vname
      FROM "Invoice" i
      LEFT JOIN "Order" o ON o.id = i."orderId"
      LEFT JOIN "Supplier" s ON s.id = COALESCE(i."supplierId", o."supplierId")
      WHERE (${input.excludeInvoiceId ?? ""} = '' OR i.id <> ${input.excludeInvoiceId ?? ""})
    ),
    m AS (
      SELECT c.*,
        ((${norm} <> '' AND c.norm = ${norm})
          OR (${stem ?? ""} <> '' AND c.norm = ${stem ?? ""})
          OR (${norm} <> '' AND regexp_replace(c.norm, '([0-9])[a-z]$', '\\1') = ${norm})) AS num_hit,
        (${amount ?? -1}::numeric > 0 AND abs(c.amount - ${amount ?? -1}::numeric) < 0.01) AS amt_hit
      FROM cand c
    )
    SELECT id, "invoiceNumber", status, amount::float AS amount, "issueDate", norm
    FROM m
    WHERE (
      -- same real supplier
      (${supplierId ?? ""} <> '' AND sid = ${supplierId ?? ""})
      -- an ad-hoc copy of this supplier's bill: same payee name, or same number and amount
      OR (${supplierId ?? ""} <> '' AND adhoc AND (
            (vname <> '' AND vname = (SELECT regexp_replace(regexp_replace(lower(sp.name), '[^a-z]', '', 'g'), '(sdnbhd|enterprise|trading|plt)', '', 'g')
                                      FROM "Supplier" sp WHERE sp.id = ${supplierId ?? ""}))
            OR (num_hit AND amt_hit)))
      -- this is an ad-hoc bill: any bill for the same payee name, or with the same number and amount
      OR (${supplierId ?? ""} = '' AND (
            (${vendorKey} <> '' AND (sname = ${vendorKey} OR vname = ${vendorKey}))
            OR (num_hit AND amt_hit)))
    )
      AND (num_hit OR (amt_hit AND "issueDate" BETWEEN ${from} AND ${to}))
    ORDER BY i."issueDate" DESC
    LIMIT 5`;

  if (rows.length === 0) return null;

  const pick = (reason: DuplicateMatch["reason"], r: (typeof rows)[number]): DuplicateMatch => ({
    invoiceId: r.id,
    invoiceNumber: r.invoiceNumber,
    status: r.status,
    amount: Number(r.amount),
    issueDate: r.issueDate.toISOString().slice(0, 10),
    reason,
  });

  const exact = rows.find((r) => norm && r.norm === norm);
  if (exact) return pick("same_number", exact);
  const variant = rows.find(
    (r) => (stem && r.norm === stem) || (norm && stripReclaimSuffix(r.norm) === norm),
  );
  if (variant) return pick("suffix_variant", variant);
  return pick("same_amount_window", rows[0]);
}

export type DedupeGuardResult =
  | { ok: true; match: DuplicateMatch | null }
  | { ok: false; match: DuplicateMatch; response: NextResponse };

/**
 * Route-level guard. Refuses with 409 unless `override` is true; an
 * overridden match is still returned so the caller can flag the row.
 */
export async function assertNoDuplicateInvoice(
  input: DedupeInput,
  opts?: { override?: boolean },
): Promise<DedupeGuardResult> {
  const match = await findDuplicateInvoice(input);
  if (!match) return { ok: true, match: null };
  if (opts?.override) return { ok: true, match };
  // Only number-based matches block. A same-amount match inside the window is
  // returned for the caller to FLAG, never to refuse: replaying 60 days of
  // production invoices, exact/suffix matches fired 4 times (all true
  // duplicates) while same-amount-within-14-days fired 204 times — weekly
  // standing orders (NYC Treats RM924 every week, BGS RM475.35 monthly) look
  // identical by amount and blocking them would stop normal work.
  if (match.reason === "same_amount_window") return { ok: true, match };
  const why =
    match.reason === "same_number"
      ? "the same invoice number"
      : match.reason === "suffix_variant"
        ? `a variant of the same number (${match.invoiceNumber})`
        : `the same amount within ${DUPLICATE_WINDOW_DAYS} days (${match.invoiceNumber})`;
  return {
    ok: false,
    match,
    response: NextResponse.json(
      {
        error: `Possible duplicate: this supplier already has an invoice with ${why} — RM ${match.amount.toFixed(2)}, ${match.status}, dated ${match.issueDate}. Check before recording it again.`,
        code: "DUPLICATE_INVOICE",
        match,
      },
      { status: 409 },
    ),
  };
}
