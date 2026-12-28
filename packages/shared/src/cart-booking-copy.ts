/**
 * Customer-facing WhatsApp copy for coffee-cart bookings.
 * Keep messages short, professional, and emoji-free.
 */

import {
  quoteCartBooking,
  cartOatMilkLine,
  parseCartEventDate,
  type CartPaymentPlan,
  type CartQuote,
} from "./cart-booking-pricing";

const EMOJI_RE =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2300}-\u{23FF}\u{2B50}\u{2934}\u{2935}\u{3030}\u{303D}]/gu;

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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
export const CART_PROCEED_BUTTON_ID = "cart_proceed";
export const CART_PROCEED_BUTTON_TITLE = "Proceed";
export const CART_SHARE_LOCATION_BUTTON_ID = "cart_share_location";
export const CART_SHARE_LOCATION_BUTTON_TITLE = "Share Location";
export const CART_QUOTE_ACTIONS_BODY = "Please review the quotation.";
export const CART_QUOTE_PIN_ACTIONS_BODY = CART_QUOTE_ACTIONS_BODY;

export function cartQuoteActionsBody(_venueKnown?: boolean): string {
  return CART_QUOTE_ACTIONS_BODY;
}

export const CART_PAY_DEPOSIT_CTA = "Pay deposit";
export const CART_PAY_FULL_CTA = "Pay now";

export const CART_CHECKOUT_UNAVAILABLE_REPLY =
  "The payment link could not be created yet. We will follow up shortly.";

/** WhatsApp Cloud API interactive reply-button body limit. */
export const WHATSAPP_REPLY_BUTTON_BODY_MAX = 1024;

export const CART_FLOW_DETAILS_INTRO = "Name, event date, start time, and venue.";
export const CART_FLOW_ADJUST_INTRO = "Update any detail, then continue to get a new quotation.";

export function formatCartCustomerDate(
  raw: string | null | undefined,
  opts?: { year?: boolean },
): string {
  const ymd = parseCartEventDate(raw);
  if (!ymd) return (raw ?? "").trim();
  const [year, month, day] = ymd.split("-").map(Number);
  const label = `${day} ${MONTHS_SHORT[month - 1]}`;
  return opts?.year === false ? label : `${label} ${year}`;
}

export function formatCartRm(amount: number, opts?: { grouped?: boolean }): string {
  const value = Number.isFinite(amount) ? amount : 0;
  if (opts?.grouped) {
    return value.toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return value.toFixed(2);
}

export function cartFirstName(customerName: string | null | undefined): string {
  const name = (customerName ?? "").trim();
  if (!name) return "";
  return name.split(/\s+/)[0] ?? name;
}

/**
 * For a party under 100 cups: why the quotation says 100, and what the same
 * booking costs in 7 oz cups when they picked 13 oz. Empty at 100 and above.
 */
export function cartSmallPartyNote(quote: CartQuote): string {
  if (!quote.minimumPackageApplied) return "";
  const lines = [
    `You asked for ${quote.requestedCups} cups. Our smallest booking is 100, so your guests can come back for a second drink.`,
  ];
  if (quote.cupSize === "13oz") {
    const smaller = quoteCartBooking("7oz", quote.requestedCups, quote.brandingRm > 0, quote.oatMilkCups);
    lines.push(`If you prefer a lower total, the same booking in 7 oz cups is RM ${formatCartRm(smaller.totalRm)}. Tap Adjust to change the cup size.`);
  }
  return lines.join("\n\n");
}

/** Sent instead of the same quotation again when a new form changes nothing we charge for. */
export function buildCartSameQuoteReply(quote: CartQuote): string {
  const note = cartSmallPartyNote(quote);
  return stripCartWhatsAppCopy(
    [
      `Your quotation stays at RM ${formatCartRm(quote.totalRm)}.`,
      ...(note ? [note] : []),
      "Tap Proceed to continue, or tell us here if you have a question.",
    ].join("\n\n"),
  );
}

export function buildCartShortQuoteBody(opts: {
  quote: CartQuote;
  plan?: CartPaymentPlan | null;
  checkoutError?: string | null;
}): string {
  const size = opts.quote.cupSize === "13oz" ? "13 oz" : "7 oz";
  const totalRm = opts.plan?.totalRm ?? opts.quote.totalRm;
  const lines = [
    `${opts.quote.cups} cups (${size}) at RM ${opts.quote.perCupRm.toFixed(2)}/cup = RM ${formatCartRm(opts.quote.drinksRm)}`,
    `Event charge RM ${formatCartRm(opts.quote.eventChargeRm)}`,
    ...(opts.quote.brandingRm > 0 ? [`Custom cart and cup branding RM ${formatCartRm(opts.quote.brandingRm)}`] : []),
    ...(opts.quote.oatMilkRm > 0 ? [cartOatMilkLine(opts.quote)] : []),
    `Total RM ${formatCartRm(totalRm)}`,
    ...(opts.quote.minimumPackageApplied ? [cartSmallPartyNote(opts.quote)] : []),
    "Please review the quotation.",
  ];
  if (opts.checkoutError) {
    lines.push(CART_CHECKOUT_UNAVAILABLE_REPLY);
  }
  return stripCartWhatsAppCopy(lines.join("\n\n"));
}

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
  return stripCartWhatsAppCopy(parts.join("\n"));
}

export function buildCartPayCtaBody(opts: {
  paymentMode: "deposit" | "full_payment";
  amountDueNowRm: number;
  remainingBalanceRm: number;
}): string {
  if (opts.paymentMode === "deposit") {
    return stripCartWhatsAppCopy(
      [
        "Terms & Conditions",
        "",
        `- Deposit to lock the booking: RM ${formatCartRm(opts.amountDueNowRm)} (non-refundable).`,
        "",
        `- Remaining balance: RM ${formatCartRm(opts.remainingBalanceRm)}, due 1 week before the event.`,
        "",
        "- Events within 7 days require full payment upfront.",
        "",
        "- The event date cannot be changed.",
        "",
        "- By proceeding with payment, you agree to these terms.",
      ].join("\n"),
    );
  }
  return stripCartWhatsAppCopy(
    [
      "Terms & Conditions",
      "",
      `- Full payment to lock the booking: RM ${formatCartRm(opts.amountDueNowRm)}.`,
      "",
      "- Events within 7 days require full payment upfront.",
      "",
      "- The event date cannot be changed.",
      "",
      "- By proceeding with payment, you agree to these terms.",
    ].join("\n"),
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

export function isCartTypedQuestion(text: string): boolean {
  const body = text.trim();
  if (!body) return false;
  if (/\?$/.test(body)) return true;
  if (isCartDiscountRequest(body)) return true;
  if (isSimpleCartOpener(body)) return true;
  return /\b(boleh|bolehkah|ke|kah|tak|tidak|apa|berapa|macam mana|how|what|when|why|can you|could you|is it|ada)\b/i.test(
    body,
  );
}

export function looksLikeCartVenueText(text: string): boolean {
  const body = text.trim();
  if (body.length < 8) return false;
  if (isCartTypedQuestion(body)) return false;
  if (/^(hi|hello|hey|salam)\b/i.test(body)) return false;
  return true;
}

export function buildCartDiscountHoldReply(opts: {
  customerName?: string | null;
  totalRm: number;
  eventDate?: string | null;
}): string {
  const name = cartFirstName(opts.customerName);
  const thanks = name ? `Thank you for asking, ${name}.` : "Thank you for asking.";
  const dateBit = opts.eventDate ? ` for your event on ${formatCartCustomerDate(opts.eventDate, { year: false })}` : "";
  return stripCartWhatsAppCopy(
    [
      `${thanks} RM ${formatCartRm(opts.totalRm, { grouped: true })} is our best rate${dateBit}, and it includes the barista, cart and setup.`,
      "",
      "Tap Proceed to continue, or Adjust if you would like to change the cup count or cup size.",
    ].join("\n"),
  );
}

export const CART_DISCOUNT_HOLD_REPLY = stripCartWhatsAppCopy(
  [
    "This is already our best event rate for the coffee cart.",
    "",
    "Tap Proceed to continue, or Adjust if you would like to change the cup count or cup size.",
  ].join("\n"),
);

export function buildCartQuoteReminder(opts: {
  customerName?: string | null;
  eventDate?: string | null;
  quote?: CartQuote | null;
}): string {
  const note = opts.quote ? cartSmallPartyNote(opts.quote) : "";
  const name = cartFirstName(opts.customerName);
  const hello = name ? `Hi ${name},` : "Hi,";
  const dateBit = opts.eventDate ? ` for ${formatCartCustomerDate(opts.eventDate)}` : "";
  return stripCartWhatsAppCopy(
    [
      `${hello} just checking in on your coffee cart quotation${dateBit}.`,
      "",
      ...(note ? [note, ""] : []),
      "Tap Proceed to continue, or Adjust if you would like to change a detail.",
    ].join("\n"),
  );
}

export function buildCartDepositReminder(opts: {
  customerName?: string | null;
  eventDate?: string | null;
  paymentMode: "deposit" | "full_payment";
  amountDueNowRm: number;
}): string {
  const name = cartFirstName(opts.customerName);
  const hello = name ? `Hi ${name},` : "Hi,";
  const dateBit = opts.eventDate ? ` on ${formatCartCustomerDate(opts.eventDate)}` : "";
  const payLine =
    opts.paymentMode === "deposit"
      ? `Pay the RM ${formatCartRm(opts.amountDueNowRm)} deposit to confirm your booking.`
      : `Pay RM ${formatCartRm(opts.amountDueNowRm)} to confirm your booking.`;
  return stripCartWhatsAppCopy([`${hello} your date${dateBit} is not locked yet.`, "", payLine].join("\n"));
}

export const CART_CLOSING_FALLBACK_REPLY =
  "Hi, thanks for messaging Celsius Coffee.\n\nWhat is the event date, and roughly how many cups?";

export const CART_ALREADY_PAID_REPLY = stripCartWhatsAppCopy(
  "Your booking is already confirmed and paid. If you want to adjust the details, tell us here and the team will help.",
);

export const CART_SUPPORT_EMAIL = "barista@celsiuscoffee.com";

/** Added to the payment message while the customer has not chosen their drinks. */
export const CART_CHOOSE_DRINKS_LINE =
  "You have not chosen your drinks yet. Reply here with your choices when you are ready.";

export function cartDepositPaidMessage(opts: {
  remainingRm: number;
  eventDate?: string | null;
  drinksChosen?: boolean;
}): string {
  const dateBit = opts.eventDate ? ` on ${formatCartCustomerDate(opts.eventDate)}` : "";
  return stripCartWhatsAppCopy(
    [
      "Payment received. Your Celsius coffee cart date is locked with the RM 100 deposit.",
      "",
      `The remaining balance of RM ${formatCartRm(opts.remainingRm)} is due 1 week before the event${dateBit}.`,
      "",
      ...(opts.drinksChosen === false ? [CART_CHOOSE_DRINKS_LINE, ""] : []),
      "Your deposit receipt is below.",
    ].join("\n"),
  );
}

export function cartPaidInFullMessage(opts: {
  eventDate?: string | null;
  eventTime?: string | null;
  drinksChosen?: boolean;
}): string {
  const when = [opts.eventDate ? formatCartCustomerDate(opts.eventDate) : "", opts.eventTime]
    .filter(Boolean)
    .join(", ");
  return stripCartWhatsAppCopy(
    [
      "Payment received. Your Celsius coffee cart booking is paid in full.",
      "",
      when ? `We will see you on ${when}.` : "We will see you at the event.",
      "",
      ...(opts.drinksChosen === false ? [CART_CHOOSE_DRINKS_LINE, ""] : []),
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
  const dateBit = opts.eventDate ? ` on ${formatCartCustomerDate(opts.eventDate)}` : "";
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
