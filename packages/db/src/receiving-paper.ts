/**
 * What paper came with a delivery. Goods can be received on a delivery order
 * (or nothing but the PO); the supplier's invoice may follow days later by
 * WhatsApp or email. Only a paper that IS an invoice may fill in the bill:
 * reading a delivery order as one would put the DO number on a payable.
 */
export type DeliveryPaper = "DO" | "INVOICE" | "BOTH";

export function parseDeliveryPaper(value: unknown): DeliveryPaper | null {
  return value === "DO" || value === "INVOICE" || value === "BOTH" ? value : null;
}

/** A bill row we made ourselves while waiting for the supplier's invoice. */
export function isWaitingForInvoice(inv: {
  invoiceNumber: string;
  dueDate: Date | null;
  status: string;
}): boolean {
  // Our own shapes only: a supplier's INV-2026-0060 is a real invoice.
  return /^(GRNI-(?:[A-Z0-9]{2,6}-)?|INV-)\d{3,6}$/i.test(inv.invoiceNumber) && inv.dueDate == null && inv.status === "PENDING";
}

/**
 * Should the photos go onto the bill and be read? An unlabelled photo (older
 * app versions) keeps the old behaviour of being filed with the bill, but it is
 * only read into the older INV- rows, as before.
 */
export function paperUse(paper: DeliveryPaper | null, invoiceNumber: string): { attach: boolean; read: boolean } {
  if (paper === "DO") return { attach: false, read: false };
  if (paper === null) return { attach: true, read: /^INV-/i.test(invoiceNumber) };
  return { attach: true, read: true };
}

export const PAPER_NOTE: Record<DeliveryPaper, string> = {
  DO: "Paper: delivery order. Waiting for the invoice.",
  INVOICE: "Paper: invoice.",
  BOTH: "Paper: delivery order and invoice.",
};

/** One line on the paper, and the item it was linked to. */
export type PaperLine = {
  text: string;
  quantity: number | null;
  uom: string | null;
  /** Price of one printed unit, when the paper shows it. */
  unitPrice: number | null;
  productId: string | null;
  /** The package the quantity is in; null = loose base units. */
  productPackageId: string | null;
  /** open = the system wasn't sure, so the Office links it. */
  state: "linked" | "open" | "skipped";
  by: "system" | "person" | null;
};

/** What was read off the photos of a delivery (Receiving.paperRead). */
export type PaperRead = {
  status: "read" | "failed";
  readAt: string;
  paper: DeliveryPaper | null;
  supplierName: string | null;
  documentNumber: string | null;
  /** Our own order number, when the supplier printed it. */
  poNumber: string | null;
  documentDate: string | null;
  total: number | null;
  lines: PaperLine[];
  /** The goods were already added to stock by this bill or another photo. */
  alreadyIn: "bill" | "delivery" | null;
  /**
   * A bill that might be for this delivery, for a person to confirm. `hold`
   * says whose goods are kept out of stock until they answer.
   */
  question: { invoiceId: string; hold: "delivery" | "bill" | null } | null;
  /** Bills a person said are not for this delivery. */
  notBills: string[];
  /** An open order this might be for, for a person to confirm. */
  orderQuestion: string | null;
  /** Orders a person said are not for this delivery. */
  notOrders: string[];
  /** When it was matched to an order that someone placed. */
  matchedAt: string | null;
  /** When staff counted it against its order. */
  countedAt: string | null;
};

/**
 * The record made for goods that came without an order is an Order too, told
 * apart by its clientRequestId. It is complete from the start: nobody approved
 * it, it is never sent, and the supplier is never asked about it.
 */
const DELIVERY_ORDER_TAG = "delivery:";
export const deliveryOrderTag = (receivingId: string) => DELIVERY_ORDER_TAG + receivingId;
export const isDeliveryOrder = (clientRequestId: string | null | undefined): boolean => !!clientRequestId?.startsWith(DELIVERY_ORDER_TAG);

/** Lines the Office still has to link. */
export function openPaperLines(read: PaperRead | null): number {
  return read && read.status === "read" && !read.alreadyIn ? read.lines.filter((l) => l.state === "open").length : 0;
}

/** How long staff can still count a delivery the system matched to an order. */
const COUNT_HOURS = 24;

/** Matched to an order that someone placed, and not counted yet. */
export function isWaitingForCount(d: { receivedAt: Date; paperRead: unknown; order: { clientRequestId: string | null } | null }): boolean {
  const read = d.paperRead as PaperRead | null;
  return !!d.order && !isDeliveryOrder(d.order.clientRequestId) && read?.status === "read" && !read.countedAt && Date.now() - d.receivedAt.getTime() < COUNT_HOURS * 3_600_000;
}

/** A match found this soon after the photo is one staff saw while the goods were still at the door. */
const MATCH_SEEN_MS = 3_600_000;

export type ScoredDelivery = {
  receivedAt: Date;
  paperRead: unknown;
  orderId: string | null;
  invoiceId: string | null;
  invoice: { issueDate: Date; paymentType: string } | null;
};

/**
 * For the performance allowance: of an outlet's deliveries dated from `from` to
 * `to`, how many did the outlet record? A delivery the Office had to enter from
 * the supplier's bill was missed. One matched to its order at the door and never
 * counted was missed too. Differences never matter here.
 */
export function recordedDeliveries(rows: ScoredDelivery[], from: Date, to: Date, now: Date): { done: number; total: number } {
  const photographed = new Set(rows.flatMap((r) => (r.paperRead && r.invoiceId ? [r.invoiceId] : [])));
  let done = 0;
  let total = 0;
  for (const r of rows) {
    const read = r.paperRead as PaperRead | null;
    const fromBill = !read && !!r.invoiceId;
    const date = fromBill && r.invoice ? r.invoice.issueDate : r.receivedAt;
    if (date < from || date > to) continue;
    if (fromBill) {
      // Something a staff member bought is not a delivery to the outlet.
      if (r.invoice?.paymentType === "STAFF_CLAIM" || photographed.has(r.invoiceId!)) continue;
      total++;
      continue;
    }
    if (read?.alreadyIn === "delivery") continue;
    const toCount = !!read?.matchedAt && !read.countedAt && Date.parse(read.matchedAt) - r.receivedAt.getTime() < MATCH_SEEN_MS;
    if (toCount && now.getTime() - r.receivedAt.getTime() < COUNT_HOURS * 3_600_000) continue;
    total++;
    if (!toCount) done++;
  }
  return { done, total };
}
