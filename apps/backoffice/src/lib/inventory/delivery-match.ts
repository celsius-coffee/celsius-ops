// Which bill a delivery without an order belongs to, and which item each line on
// its paper is. Pure rules, tested in delivery-match.test.ts; read-delivery.ts
// does the reading and saving.

import type { DeliveryPaper, PaperLine } from "@celsius/db";
import { isPlaceholderNumber } from "./placeholder-number";

const DAY_MS = 86_400_000;
/** A bill with the same number can be this far from the delivery. */
export const SAME_NUMBER_DAYS = 60;
/** Without the same number, the bill has to be this close. */
export const MAYBE_DAYS = 7;

/** The digits of a document number without leading zeros; null when there is too little to compare. */
export function documentDigits(n: string | null | undefined): string | null {
  if (!n || isPlaceholderNumber(n)) return null;
  const digits = n.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length >= 3 ? digits : null;
}

/** IVCT-16222 and IVCT-00016222 are the same document. */
export function sameDocumentNumber(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = documentDigits(a);
  return x !== null && x === documentDigits(b);
}

export type BillSide = { supplierId: string | null; outletId: string; number: string | null; date: Date; total: number; productIds: string[] };
export type DeliverySide = BillSide & { paper: DeliveryPaper | null };

/**
 * same: same supplier, outlet and number. maybe: a person has to say, because
 * the paper has no usable number (or is a delivery order, which carries its own).
 */
export function compareBill(bill: BillSide, delivery: DeliverySide): "same" | "maybe" | "no" {
  if (!bill.supplierId || bill.supplierId !== delivery.supplierId) return "no";
  const days = Math.abs(bill.date.getTime() - delivery.date.getTime()) / DAY_MS;
  if (sameDocumentNumber(bill.number, delivery.number)) {
    if (days > SAME_NUMBER_DAYS) return "no";
    return bill.outletId === delivery.outletId ? "same" : "maybe";
  }
  if (bill.outletId !== delivery.outletId || days > MAYBE_DAYS) return "no";
  // Two invoices with different numbers are two invoices.
  if (delivery.paper !== "DO" && documentDigits(bill.number) && documentDigits(delivery.number)) return "no";
  if (bill.total > 0 && Math.abs(bill.total - delivery.total) < 0.05) return "maybe";
  const theirs = new Set(bill.productIds);
  const shared = new Set(delivery.productIds.filter((id) => theirs.has(id))).size;
  const smaller = Math.min(theirs.size, new Set(delivery.productIds).size);
  return smaller > 0 && shared * 2 >= smaller ? "maybe" : "no";
}

/** The one certain match, or the nearest possible one for a person to confirm. */
export function pickMatch<T>(
  candidates: T[],
  compare: (c: T) => "same" | "maybe" | "no",
  daysAway: (c: T) => number,
): { match: T; certain: boolean } | null {
  const graded = candidates.map((c) => ({ c, grade: compare(c) })).filter((g) => g.grade !== "no");
  const same = graded.filter((g) => g.grade === "same");
  const pool = same.length ? same : graded;
  if (pool.length === 0) return null;
  const nearest = pool.reduce((a, b) => (daysAway(b.c) < daysAway(a.c) ? b : a));
  return { match: nearest.c, certain: same.length === 1 };
}

/** How a line is written on this supplier's paper, for remembering a person's link. */
export function lineKey(text: string, uom: string | null): string {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${clean(text)}|${clean(uom ?? "")}`;
}

/** One line as the model read it. */
export type ReadLine = { text: string; quantity: number | null; uom: string | null; unitPrice: number | null; productId: string | null; productPackageId: string | null; sure: boolean };

/**
 * Link each line to an item. A line is linked by itself only when a person
 * linked the same wording from this supplier before, or when the model is sure
 * and the supplier is known to sell us that item. Anything else stays open.
 */
export function linkLines(
  lines: ReadLine[],
  ctx: {
    /** lineKey -> the item a person chose for it. */
    remembered: Map<string, { productId: string; productPackageId: string | null }>;
    /** Items this supplier sells us. */
    supplierProducts: Set<string>;
    /** Packages of each item; an item that isn't here isn't active. */
    packages: Map<string, string[]>;
  },
): PaperLine[] {
  return lines.map((l) => {
    const known = ctx.remembered.get(lineKey(l.text, l.uom));
    const product = known ?? { productId: l.productId, productPackageId: l.productPackageId };
    const packages = product.productId ? ctx.packages.get(product.productId) : undefined;
    const packageFits = !!packages && (product.productPackageId === null || packages.includes(product.productPackageId));
    const sure = !!known || (l.sure && !!l.productId && ctx.supplierProducts.has(l.productId));
    const counted = l.quantity !== null && Number.isFinite(l.quantity) && l.quantity > 0;
    const linked = sure && packageFits && counted;
    return {
      text: l.text,
      quantity: counted ? l.quantity : null,
      uom: l.uom,
      unitPrice: l.unitPrice !== null && l.unitPrice > 0 ? l.unitPrice : null,
      // Kept on an open line too, as the suggestion the Office starts from.
      productId: packages ? product.productId : null,
      productPackageId: packageFits ? product.productPackageId : null,
      state: linked ? "linked" : "open",
      by: linked ? "system" : null,
    };
  });
}

export type OpenOrder = { id: string; number: string; date: Date; productIds: string[]; billNumbers: string[] };

const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * The open order a delivery is for. The orders are already this supplier's and
 * outlet's. Certain when the paper carries our order number or the number of a
 * bill on the order, or when one order shares the most items. Null = no order.
 */
export function pickOrder(
  orders: OpenOrder[],
  paper: { poNumber: string | null; documentNumber: string | null; date: Date; productIds: string[]; openLines: number },
): { order: OpenOrder; certain: boolean } | null {
  const printed = paper.poNumber ? plain(paper.poNumber) : "";
  const named = orders.filter((o) => plain(o.number) === printed || o.billNumbers.some((n) => sameDocumentNumber(n, paper.documentNumber)));
  if (named.length === 1) return { order: named[0], certain: true };

  const ours = new Set(paper.productIds);
  const away = (o: OpenOrder) => Math.abs(o.date.getTime() - paper.date.getTime());
  const ranked = (named.length ? named : orders)
    .map((o) => ({ o, shared: new Set(o.productIds.filter((id) => ours.has(id))).size, size: new Set(o.productIds).size }))
    .sort((a, b) => b.shared - a.shared || away(a.o) - away(b.o));
  const best = ranked[0];
  if (!best) return null;
  // Nothing in common: another delivery, unless some lines aren't known yet.
  if (best.shared === 0) return named.length || paper.openLines > 0 ? { order: best.o, certain: false } : null;
  const enough = best.shared * 2 >= Math.min(best.size, ours.size);
  return { order: best.o, certain: enough && ranked[1]?.shared !== best.shared };
}
