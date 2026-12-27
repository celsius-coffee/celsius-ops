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
