import type { Prisma } from "@prisma/client";

// Bills that stand on their own.
//
// A payment request ("finance, please pay this vendor") and a staff claim ("I
// paid, pay me back") have no purchase order. They used to get an Order row
// anyway, purely to hold the number, the items and the claimant. New ones are
// an Invoice with `billRef` (the PC-<outlet>-NNNN number staff quote), its own
// `lines`, and deliveries pointing at it through Receiving.invoiceId.
//
// Bills recorded before that still have their Order row, so every reader has to
// cope with both. These helpers are the one place that knows the difference.

type Named<T> = T | null | undefined;

/** Is this a bill with no order behind it, created as a request or claim? */
export function isStandaloneBill(bill: { orderId?: string | null; billRef?: string | null }): boolean {
  return !bill.orderId && !!bill.billRef;
}

/** The person to reimburse, wherever the bill records them. */
export function billClaimant<T>(bill: { claimedBy?: Named<T>; order?: { claimedBy?: Named<T> } | null }): T | null {
  return bill.claimedBy ?? bill.order?.claimedBy ?? null;
}

/** The number staff know the bill by: the PO's, else the bill's own reference. */
export function billReference(bill: { billRef?: string | null; order?: { orderNumber: string } | null }): string | null {
  return bill.order?.orderNumber ?? bill.billRef ?? null;
}

/** PURCHASE_ORDER / PAYMENT_REQUEST / PAY_AND_CLAIM, or null for a bill with no such history. */
export function billOrderType(bill: {
  billRef?: string | null;
  paymentType?: string | null;
  order?: { orderType: string } | null;
}): string | null {
  if (bill.order) return bill.order.orderType;
  if (!bill.billRef) return null;
  return bill.paymentType === "STAFF_CLAIM" ? "PAY_AND_CLAIM" : "PAYMENT_REQUEST";
}

/** Every payment request, old or new. */
export const PAYMENT_REQUEST_WHERE: Prisma.InvoiceWhereInput = {
  OR: [
    { order: { is: { orderType: "PAYMENT_REQUEST" } } },
    { orderId: null, billRef: { not: null }, paymentType: "SUPPLIER" },
  ],
};

/** Bills tied to an order or recorded as a request/claim, i.e. not loose imports. */
export const HAS_ORDER_OR_REF_WHERE: Prisma.InvoiceWhereInput = {
  OR: [{ orderId: { not: null } }, { billRef: { not: null } }],
};

/** Bills with no order, created as a request or claim. */
export const STANDALONE_BILL_WHERE = { orderId: null, billRef: { not: null } } satisfies Prisma.InvoiceWhereInput;

export type BillLineInput = {
  productId: string;
  productPackageId?: string | null;
  quantity: number;
  unitPrice: number;
};

type Tx = Pick<Prisma.TransactionClient, "$queryRaw" | "product">;

/** Rows for `lines: { create }`, numbered in the order given, described by product name. */
export async function billLineRows(tx: Pick<Tx, "product">, items: BillLineInput[] | null | undefined) {
  if (!items?.length) return [];
  const products = await tx.product.findMany({
    where: { id: { in: [...new Set(items.map((i) => i.productId))] } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(products.map((p) => [p.id, p.name]));
  return items.map((i, idx) => ({
    lineNo: idx + 1,
    description: nameOf.get(i.productId) ?? "Unknown item",
    productId: i.productId,
    productPackageId: i.productPackageId || null,
    quantity: i.quantity,
    unitPrice: i.unitPrice,
    amount: Number(i.quantity) * Number(i.unitPrice),
  }));
}

/**
 * Next PC-<outlet>-NNNN. Reads old Order numbers and new bill references
 * together, so the sequence staff see carries on without a gap or a repeat.
 */
export async function nextBillRef(tx: Pick<Tx, "$queryRaw">, outletCode: string): Promise<string> {
  const prefix = `PC-${outletCode}-`;
  const rows = await tx.$queryRaw<Array<{ last: number | null }>>`
    SELECT MAX(substr(ref, length(${prefix}::text) + 1)::int) AS last
    FROM (
      SELECT "orderNumber" AS ref FROM "Order"
      UNION ALL
      SELECT "billRef" FROM "Invoice" WHERE "billRef" IS NOT NULL
    ) refs
    WHERE starts_with(ref, ${prefix}::text)
      AND substr(ref, length(${prefix}::text) + 1) ~ '^[0-9]{1,8}$'`;
  return `${prefix}${String((rows[0]?.last ?? 0) + 1).padStart(4, "0")}`;
}

/**
 * Next GRNI placeholder number, used when the supplier's own number is not
 * known yet. Same shape as mintPlaceholderNumber, but counted from the highest
 * number in use so a deleted bill can never cause a repeat.
 */
export async function nextPlaceholderNumber(tx: Pick<Tx, "$queryRaw">, outletCode: string): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last: number | null }>>`
    SELECT MAX(substring("invoiceNumber" from '[0-9]+$')::int) AS last
    FROM "Invoice"
    WHERE "invoiceNumber" ~ '^GRNI-([A-Za-z0-9]{2,6}-)?[0-9]{3,6}$'`;
  const seq = String((rows[0]?.last ?? 0) + 1).padStart(4, "0");
  // Only codes the placeholder pattern recognises go in the number (not "CF Nilai").
  return /^[A-Za-z0-9]{2,6}$/.test(outletCode) ? `GRNI-${outletCode}-${seq}` : `GRNI-${seq}`;
}

/** Postgres/Prisma "that value is already taken". */
export function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";
}

/**
 * Run a create that mints its own numbers, again from the start if another
 * submit took the number first. The WHOLE transaction has to be repeated:
 * Postgres refuses every further statement in one that has already failed.
 */
export async function withNumberRetry<T>(run: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      if (!isUniqueViolation(e) || attempt >= attempts) throw e;
    }
  }
}
