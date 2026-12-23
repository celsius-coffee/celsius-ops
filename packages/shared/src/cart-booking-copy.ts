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
    .replace(/\n{4,}/g, "\n\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +,/g, ",")
    .trim();
}

export const CART_EVENTS_HERO_IMAGE_URL = "https://celsiuscoffee.com/img/events-hero.jpg";
export const CART_BOOKING_PAGE_URL = "https://celsiuscoffee.com/events";

export const CART_EVENT_DRINK_MENU = [
  "Black",
  "Latte",
  "Caramel Latte",
  "Hazelnut Latte",
  "Matcha",
  "Chocolate",
] as const;

export const CART_EVENTS_PHOTO_CAPTION = stripCartWhatsAppCopy(
  ["Celsius Coffee Cart", "", "Live espresso bar for your event."].join("\n"),
);

export const CART_ADJUST_BUTTON_ID = "cart_adjust";
export const CART_ADJUST_BUTTON_TITLE = "Adjust";
export const CART_SHARE_LOCATION_BUTTON_ID = "cart_share_location";
export const CART_SHARE_LOCATION_BUTTON_TITLE = "Share Location";
export const CART_QUOTE_ACTIONS_BODY =
  "Share the venue, or tap Adjust to change a detail.";
export const CART_QUOTE_PIN_ACTIONS_BODY =
  "Tap Adjust to change a detail, or Share Location to add a pin.";

export function cartQuoteActionsBody(venueKnown: boolean): string {
  return venueKnown ? CART_QUOTE_PIN_ACTIONS_BODY : CART_QUOTE_ACTIONS_BODY;
}

export const CART_PAY_DEPOSIT_CTA = "Pay deposit";
export const CART_PAY_FULL_CTA = "Pay now";

export const CART_CHECKOUT_UNAVAILABLE_REPLY =
  "The payment link could not be created yet. We will follow up shortly.";

/** WhatsApp Cloud API interactive reply-button body limit. */
export const WHATSAPP_REPLY_BUTTON_BODY_MAX = 1024;

export const CART_QUOTATION_PAYMENT_TERMS = [
  "Terms & Conditions",
  "- The deposit is non-refundable.",
  "- The event date cannot be changed.",
  "- By proceeding with payment, you agree to these terms.",
].join("\n");

export function cartQuotationPayLine(opts: {
  paymentMode: "deposit" | "full_payment";
  amountDueNowRm: number;
  remainingBalanceRm: number;
}): string {
  if (opts.paymentMode === "deposit") {
    return `RM ${opts.amountDueNowRm.toFixed(2)} deposit locks the date. Balance RM ${opts.remainingBalanceRm.toFixed(2)} is due 1 week before the event.`;
  }
  return `Full payment of RM ${opts.amountDueNowRm.toFixed(2)} is due now.`;
}

export function cartPayCtaLabel(paymentMode: "deposit" | "full_payment"): string {
  return paymentMode === "deposit" ? CART_PAY_DEPOSIT_CTA : CART_PAY_FULL_CTA;
}

export function buildCartQuotationWhatsAppBody(opts: {
  summary: string;
  checkoutUrl?: string | null;
  paymentMode?: "deposit" | "full_payment";
  amountDueNowRm?: number;
  remainingBalanceRm?: number;
  invoiceNumber?: string;
  pdfSent?: boolean;
  checkoutError?: string;
  venueKnown?: boolean;
}): string {
  const parts = [opts.summary.trim()];
  if (!opts.checkoutUrl && opts.checkoutError) {
    parts.push("", CART_CHECKOUT_UNAVAILABLE_REPLY);
  }
  parts.push("", cartQuoteActionsBody(opts.venueKnown === true));
  return stripCartWhatsAppCopy(parts.join("\n"));
}

export function buildCartPayCtaBody(opts: {
  paymentMode: "deposit" | "full_payment";
  amountDueNowRm: number;
  remainingBalanceRm: number;
}): string {
  return stripCartWhatsAppCopy(
    [CART_QUOTATION_PAYMENT_TERMS, "", cartQuotationPayLine(opts)].join("\n"),
  );
}

export function cartQuotationBodyExceedsWhatsAppLimit(body: string): boolean {
  return body.length > WHATSAPP_REPLY_BUTTON_BODY_MAX;
}

export function cartVenueSavedReply(venueLabel: string): string {
  const label = venueLabel.trim();
  return stripCartWhatsAppCopy(label ? `Venue saved.\n${label}` : "Venue saved.");
}

export function cartFirstEnquiryReply(opts?: { bookingFormAvailable?: boolean }): string {
  if (opts?.bookingFormAvailable === false) {
    return stripCartWhatsAppCopy(
      ["Hi! Thank you for your interest in Celsius Coffee Cart.", "", "What is the event date, and roughly how many cups?"].join(
        "\n",
      ),
    );
  }
  return "Hi! Thank you for your interest in Celsius Coffee Cart.";
}

export function isSimpleCartOpener(text: string): boolean {
  const body = text.trim().toLowerCase().replace(/[!?.,]+$/g, "");
  if (!body || body.length > 72) return false;
  if (/\d/.test(body)) return false;
  return /^(hi|hello|hey|hai|helo|yo|salam|assalamualaikum|good (morning|afternoon|evening)|nak tanya|info|price|harga|menu|details?|coffee cart|cart|book(ing)?( a| the)?( coffee)? cart|nak book( cart)?)$/i.test(
    body,
  );
}

export function isCartDiscountRequest(text: string): boolean {
  const body = text.trim().toLowerCase();
  if (!body) return false;
  return /\b(discount|cheaper|lower (the )?price|too expensive|kurang(kan)?|murah|nego|boleh kurang|reduce the price|best price)\b/i.test(
    body,
  );
}

export const CART_DISCOUNT_HOLD_REPLY = stripCartWhatsAppCopy(
  [
    "This is already our best event rate for the coffee cart.",
    "If you would like to fit a different budget, tap Adjust to change the cup count or cup size.",
  ].join("\n"),
);

export const CART_CLOSING_FALLBACK_REPLY =
  "Hi, thanks for messaging Celsius Coffee.\n\nWhat is the event date, and roughly how many cups?";

export const CART_ALREADY_PAID_REPLY = stripCartWhatsAppCopy(
  "Your booking is already confirmed and paid. If you want to adjust the details, tell us here and the team will help.",
);

export const CART_SUPPORT_EMAIL = "barista@celsiuscoffee.com";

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
    return stripCartWhatsAppCopy(`Quotation ${opts.invoiceNumber}. RM 100 deposit locks the date.`);
  }
  return stripCartWhatsAppCopy(
    `Quotation ${opts.invoiceNumber}. Full payment RM ${opts.amountDueNowRm.toFixed(2)}.`,
  );
}

export function cartPaidInvoiceCaption(paidInFull: boolean): string {
  return paidInFull
    ? "Paid invoice for your Celsius coffee cart booking."
    : "Deposit receipt for your Celsius coffee cart booking.";
}
