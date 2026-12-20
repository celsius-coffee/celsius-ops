/**
 * Customer-facing WhatsApp copy for coffee-cart bookings.
 * Keep messages short, professional, and emoji-free.
 */

const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2300}-\u{23FF}\u{2B50}\u{2934}\u{2935}\u{3030}\u{303D}]/gu;

export function containsCartEmoji(text: string): boolean {
  EMOJI_RE.lastIndex = 0;
  return EMOJI_RE.test(text);
}

export function stripCartWhatsAppCopy(text: string): string {
  return text
    .replace(/\u2014/g, ",")
    .replace(/\u2013/g, "-")
    .replace(EMOJI_RE, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +,/g, ",")
    .trim();
}

export const CART_EVENTS_HERO_IMAGE_URL = "https://celsiuscoffee.com/img/events-hero.jpg";

export const CART_EVENT_DRINK_MENU = [
  "Black",
  "Latte",
  "Caramel Latte",
  "Hazelnut Latte",
  "Matcha",
  "Chocolate",
] as const;

export const CART_EVENTS_PHOTO_CAPTION = stripCartWhatsAppCopy(
  [
    "Celsius mobile espresso bar",
    "Tell us the date and roughly how many cups or guests. We will match the cart setup and price.",
    "Menu: Black, Latte, Caramel Latte, Hazelnut Latte, Matcha, Chocolate. Oat milk available. Halal-friendly.",
    "KL, Shah Alam, PJ, Subang, Putrajaya, Cyberjaya, Nilai, Selangor. Need 2m x 2m and a 13A socket.",
  ].join("\n"),
);

export const CART_CLOSING_FALLBACK_REPLY =
  "Hi, thanks for messaging Celsius Coffee.\nWhat is the event date, and roughly how many cups?";

export function cartDepositPaidMessage(opts: {
  remainingRm: number;
  eventDate?: string | null;
}): string {
  const dateBit = opts.eventDate ? ` on ${opts.eventDate}` : "";
  return stripCartWhatsAppCopy(
    [
      "Payment received. Your Celsius coffee cart date is locked with the RM 100 deposit.",
      `The remaining balance of RM ${opts.remainingRm.toFixed(2)} is due 1 week before the event${dateBit}.`,
      "The deposit receipt is attached.",
    ].join("\n"),
  );
}

export function cartPaidInFullMessage(opts: {
  eventDate?: string | null;
  eventTime?: string | null;
}): string {
  const when = [opts.eventDate, opts.eventTime].filter(Boolean).join(", ");
  return stripCartWhatsAppCopy(
    [
      "Payment received. Your Celsius coffee cart booking is paid in full.",
      when ? `We will see you on ${when}.` : "We will see you at the event.",
      "The paid invoice is attached.",
    ].join("\n"),
  );
}

export function cartBalanceReminderMessage(opts: {
  customerName?: string | null;
  eventDate?: string | null;
  remainingRm: number;
  checkoutUrl: string;
}): string {
  const hello = opts.customerName?.trim() ? `Hi ${opts.customerName.trim()},` : "Hi,";
  const dateBit = opts.eventDate ? ` on ${opts.eventDate}` : "";
  return stripCartWhatsAppCopy(
    [
      `${hello} your Celsius coffee cart event is${dateBit}.`,
      `The remaining balance of RM ${opts.remainingRm.toFixed(2)} is due now, 1 week before the event.`,
      `Pay here: ${opts.checkoutUrl}`,
    ].join("\n"),
  );
}

export function cartInvoiceCaption(opts: {
  invoiceNumber: string;
  paymentMode: "deposit" | "full_payment";
  amountDueNowRm: number;
}): string {
  if (opts.paymentMode === "deposit") {
    return stripCartWhatsAppCopy(
      `Invoice ${opts.invoiceNumber}. RM 100 deposit locks the date today. Balance is due 1 week before the event.`,
    );
  }
  return stripCartWhatsAppCopy(
    `Invoice ${opts.invoiceNumber}. Full payment of RM ${opts.amountDueNowRm.toFixed(2)} locks the slot today.`,
  );
}

export function cartPaidInvoiceCaption(paidInFull: boolean): string {
  return paidInFull
    ? "Paid invoice for your Celsius coffee cart booking."
    : "Deposit receipt for your Celsius coffee cart booking.";
}
