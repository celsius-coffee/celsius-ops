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
