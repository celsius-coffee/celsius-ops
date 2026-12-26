/**
 * The WhatsApp order message and links, for orders a person sends by hand.
 *
 * Procurement picks the chat: the supplier's own number, or WhatsApp's picker
 * for a group (WhatsApp has no link that opens a group with text in it). Both
 * open with the same message, one item per row. Opening WhatsApp proves
 * nothing was sent, so the order only moves on when a person marks it sent.
 */
import { formatWhatsAppOrder } from "@celsius/shared";

export type OrderMessageInput = {
  orderNumber: string;
  outletName: string;
  outletAddress?: string | null;
  /** YYYY-MM-DD or an ISO timestamp. */
  deliveryDate?: string | null;
  notes?: string | null;
  items: Array<{ name: string; quantity: number; unit: string }>;
};

/** Read the calendar day as written; a timezone shift must not move a delivery. */
export function formatOrderDay(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function buildOrderMessage(input: OrderMessageInput, now: Date = new Date()): string {
  const base = formatWhatsAppOrder({
    outletName: `Celsius Coffee, ${input.outletName}`,
    orderNumber: input.orderNumber,
    date: now.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur" }),
    items: input.items.map((i) => ({ name: i.name, quantity: i.quantity, uom: i.unit })),
    deliveryDate: input.deliveryDate ? formatOrderDay(input.deliveryDate) : undefined,
    address: input.outletAddress?.trim() || undefined,
  });
  const notes = input.notes?.trim();
  if (!notes) return base;
  const end = base.lastIndexOf("\n\nThank you!");
  return `${base.slice(0, end)}\nNotes: ${notes}${base.slice(end)}`;
}

/** wa.me needs the country code, so a local 01x number becomes 601x. */
export function whatsAppNumber(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/[^0-9]/g, "");
  return digits.startsWith("0") ? `6${digits}` : digits;
}

/** `direct` is null when the supplier has no number saved; the picker always works. */
export function orderWhatsAppLinks(phone: string | null | undefined, message: string): { direct: string | null; picker: string } {
  const number = whatsAppNumber(phone);
  const text = encodeURIComponent(message);
  return {
    direct: number ? `https://wa.me/${number}?text=${text}` : null,
    picker: `https://wa.me/?text=${text}`,
  };
}
