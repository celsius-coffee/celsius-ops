/**
 * Deterministic handlers for WhatsApp Flow nfm_reply, reply buttons, native
 * location pins, and typed venue / quote edits.
 * Recalculates pricing server-side. Never trusts client-submitted totals.
 * Checkout is created at quotation time so the payment link can be sent with the quotation.
 */
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import {
  CART_ADJUST_BUTTON_ID,
  CART_ALREADY_PAID_REPLY,
  CART_DISCOUNT_HOLD_REPLY,
  CART_SHARE_LOCATION_BUTTON_ID,
  buildCartPayCtaBody,
  buildCartQuotationWhatsAppBody,
  cartBookingBlocksNewQuote,
  cartFlowSummary,
  cartVenueConfirmationLabel,
  cartVenueForCheckout,
  cartVenueIsPending,
  cartVenueSavedReply,
  formatCartVenueLocation,
  formatCartVenueText,
  isCartDiscountRequest,
  parseCartBookingFlowResponse,
  parseCartQuoteEdit,
  planCartPayment,
  resolveCartQuoteCups,
  stripCartWhatsAppCopy,
  type CartBookingDetails,
  type CartCupSize,
  type CartPaymentMode,
  type CartVenuePin,
} from "@celsius/shared";
import { fulfillCartBookingCheckout } from "./fulfill";
import {
  markCartThreadAwaitingVenue,
  sendCartBookingFlowMessage,
  sendCartLocationRequest,
  sendCartPayCta,
  sendCartQuoteActionButtons,
} from "./interactive";
import {
  customerFacingCollected,
  preserveCartTestFlags,
} from "./test-mode";

export type CollectedCartDetails = CartBookingDetails & {
  awaitingVenue?: boolean;
  venueLat?: number;
  venueLng?: number;
  venueName?: string;
  venueAddress?: string;
  discountRm?: number;
  paymentMode?: CartPaymentMode;
  startTime?: string;
  eventTypeId?: string;
  checkoutUrl?: string;
  bookingId?: string;
  quoteSent?: boolean;
};

export function readCollectedCartDetails(collected: unknown): CollectedCartDetails {
  return customerFacingCollected(collected) as CollectedCartDetails;
}

async function saveCollected(opts: {
  threadId: string;
  previous: unknown;
  next: CollectedCartDetails;
  customerName?: string | null;
  status?: string;
}) {
  await prisma.cartBookingThread.update({
    where: { id: opts.threadId },
    data: {
      collected: preserveCartTestFlags(opts.previous, opts.next as Record<string, unknown>) as Prisma.InputJsonValue,
      customerName: opts.customerName ?? undefined,
      status: opts.status ?? "quoted",
    },
  });
}

async function latestCartBooking(phone: string): Promise<{ status: string; paymentType: string | null } | null> {
  return prisma.cartBooking.findFirst({
    where: { phone },
    orderBy: { createdAt: "desc" },
    select: { status: true, paymentType: true },
  });
}

function threadStatusAfterVenue(
  booking: { status: string; paymentType: string | null } | null,
  hasCheckout: boolean,
): string {
  if (booking && cartBookingBlocksNewQuote(booking.status)) return "booked";
  if (
    booking?.status === "awaiting_full_payment" ||
    (hasCheckout && booking?.paymentType === "full_payment")
  ) {
    return "awaiting_full_payment";
  }
  if (hasCheckout || booking?.status === "awaiting_deposit") return "awaiting_deposit";
  return "quoted";
}

async function persistBookingVenue(phone: string, location: string) {
  await prisma.cartBooking.updateMany({
    where: {
      phone,
      status: {
        in: ["quoted", "awaiting_deposit", "awaiting_full_payment", "awaiting_balance", "paid", "PAID_IN_FULL"],
      },
    },
    data: { location },
  });
}

export async function sendCartQuotationWithCheckout(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  details: CollectedCartDetails;
  replyToWaId?: string;
  now?: Date;
}): Promise<{ handled: boolean; reply: string; checkoutUrl: string | null }> {
  const existing = await latestCartBooking(opts.phone);
  if (cartBookingBlocksNewQuote(existing?.status)) {
    return { handled: true, reply: CART_ALREADY_PAID_REPLY, checkoutUrl: null };
  }

  const requestedRaw = Number(opts.details.requestedCups ?? opts.details.cups);
  const billedCups = Number.isFinite(requestedRaw) ? resolveCartQuoteCups(requestedRaw) : opts.details.cups;
  const normalized: CollectedCartDetails = {
    ...opts.details,
    cups: billedCups ?? opts.details.cups,
    requestedCups: Number.isFinite(requestedRaw) ? Math.round(requestedRaw) : opts.details.requestedCups,
    discountRm: 0,
  };
  const plan = normalized.cupSize && normalized.cups && normalized.eventDate
    ? planCartPayment(
        normalized.cupSize === "13oz" ? "13oz" : "7oz",
        Number(normalized.requestedCups ?? normalized.cups),
        normalized.eventDate,
        opts.now ?? new Date(),
        0,
        normalized.branding === true,
      )
    : null;
  const summary = cartFlowSummary(normalized, plan);
  const checkoutDetails: CollectedCartDetails = {
    ...normalized,
    cups: plan?.quote.cups ?? normalized.cups,
    location: cartVenueForCheckout(normalized.location),
    packageNotes: normalized.packageNotes?.trim() ? normalized.packageNotes : "none",
    discountRm: 0,
  };

  const fulfilled = await fulfillCartBookingCheckout({
    phone: opts.phone,
    fromNumber: opts.fromNumber,
    details: checkoutDetails,
  });

  if (!fulfilled.ok) {
    console.error("[cart-closing] quotation checkout failed:", fulfilled.error);
    await saveCollected({
      threadId: opts.threadId,
      previous: opts.previousCollected,
      next: { ...checkoutDetails, quoteSent: true },
      customerName: checkoutDetails.customerName,
    });
    const body = buildCartQuotationWhatsAppBody({
      summary,
      checkoutError: fulfilled.error,
      venueKnown: !cartVenueIsPending(checkoutDetails.location),
    });
    const sent = await sendCartQuoteActionButtons({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
      body,
    });
    return {
      handled: true,
      reply: sent.ok ? "" : body,
      checkoutUrl: null,
    };
  }

  const next: CollectedCartDetails = {
    ...checkoutDetails,
    checkoutUrl: fulfilled.checkoutUrl,
    bookingId: fulfilled.bookingId,
    paymentMode: fulfilled.paymentMode,
    quoteSent: true,
    awaitingVenue: cartVenueIsPending(checkoutDetails.location),
  };
  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
    status: fulfilled.paymentMode === "full_payment" ? "awaiting_full_payment" : "awaiting_deposit",
  });

  const body = buildCartQuotationWhatsAppBody({
    summary,
    checkoutUrl: fulfilled.checkoutUrl,
    paymentMode: fulfilled.paymentMode,
    amountDueNowRm: fulfilled.amountDueNowRm,
    remainingBalanceRm: fulfilled.remainingBalanceRm,
    invoiceNumber: fulfilled.invoiceNumber,
    pdfSent: fulfilled.pdfSent,
    venueKnown: !cartVenueIsPending(checkoutDetails.location),
  });
  const sent = await sendCartQuoteActionButtons({
    to: opts.phone,
    from: opts.fromNumber,
    replyToWaId: opts.replyToWaId,
    body,
  });

  const payBody = buildCartPayCtaBody({
    paymentMode: fulfilled.paymentMode,
    amountDueNowRm: fulfilled.amountDueNowRm,
    remainingBalanceRm: fulfilled.remainingBalanceRm,
  });
  const pay = await sendCartPayCta({
    to: opts.phone,
    from: opts.fromNumber,
    body: payBody,
    checkoutUrl: fulfilled.checkoutUrl,
    paymentMode: fulfilled.paymentMode,
    replyToWaId: opts.replyToWaId,
  });

  if (!sent.ok) {
    return {
      handled: true,
      reply: pay.ok ? body : `${body}\n\n${payBody}\n${fulfilled.checkoutUrl}`,
      checkoutUrl: fulfilled.checkoutUrl,
    };
  }

  if (!pay.ok) {
    return {
      handled: true,
      reply: `${payBody}\n${fulfilled.checkoutUrl}`,
      checkoutUrl: fulfilled.checkoutUrl,
    };
  }

  return { handled: true, reply: "", checkoutUrl: fulfilled.checkoutUrl };
}

export async function handleCartBookingFlowReply(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  responseJson: string | Record<string, unknown> | null | undefined;
  replyToWaId?: string;
  now?: Date;
}): Promise<{ handled: boolean; reply: string; sendLocationRequest: boolean; checkoutUrl: string | null }> {
  let parsed;
  try {
    parsed = parseCartBookingFlowResponse(opts.responseJson, opts.now);
  } catch (e) {
    return {
      handled: true,
      reply: stripCartWhatsAppCopy(
        e instanceof Error
          ? `Could not read the booking form. ${e.message} Please try Get quotation again, or type the details here.`
          : "Could not read the booking form. Please try again, or type the details here.",
      ),
      sendLocationRequest: false,
      checkoutUrl: null,
    };
  }

  if (!parsed.plan) {
    return {
      handled: true,
      reply: "That event date is not available. Please pick a future date in Malaysia time.",
      sendLocationRequest: false,
      checkoutUrl: null,
    };
  }

  const previous = readCollectedCartDetails(opts.previousCollected);
  const next: CollectedCartDetails = {
    ...previous,
    customerName: parsed.details.customerName ?? undefined,
    eventDate: parsed.details.eventDate ?? undefined,
    eventTime: parsed.details.eventTime ?? undefined,
    startTime: parsed.startTime,
    eventTypeId: parsed.eventTypeId,
    cupSize: parsed.details.cupSize as CartCupSize,
    cups: parsed.details.cups ?? undefined,
    requestedCups: parsed.details.requestedCups ?? undefined,
    packageNotes: parsed.details.packageNotes ?? "none",
    branding: parsed.details.branding === true,
    location: parsed.details.location ?? previous.location,
    discountRm: 0,
    awaitingVenue: cartVenueIsPending(parsed.details.location ?? previous.location),
  };

  const quoted = await sendCartQuotationWithCheckout({
    threadId: opts.threadId,
    phone: opts.phone,
    fromNumber: opts.fromNumber,
    previousCollected: opts.previousCollected,
    details: next,
    replyToWaId: opts.replyToWaId,
    now: opts.now,
  });

  return {
    handled: true,
    reply: quoted.reply,
    sendLocationRequest: false,
    checkoutUrl: quoted.checkoutUrl,
  };
}

export async function handleCartClosingButton(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  buttonId?: string | null;
  buttonTitle?: string | null;
  replyToWaId?: string;
}): Promise<{ handled: boolean; reply: string }> {
  const id = (opts.buttonId || "").trim();
  const title = (opts.buttonTitle || "").trim().toLowerCase();
  const previous = readCollectedCartDetails(opts.previousCollected);

  if (id === CART_ADJUST_BUTTON_ID || title === "adjust" || title === "edit details") {
    const existing = await latestCartBooking(opts.phone);
    if (cartBookingBlocksNewQuote(existing?.status)) {
      return { handled: true, reply: CART_ALREADY_PAID_REPLY };
    }
    const sent = await sendCartBookingFlowMessage({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
      collected: previous as Record<string, unknown>,
      body: "Tap Get quotation to update any detail. We will send a fresh quotation after you submit.",
    });
    return {
      handled: true,
      reply: sent.ok
        ? ""
        : "Please type the detail you want to change, for example 150 cups or 13 oz.",
    };
  }

  if (id === CART_SHARE_LOCATION_BUTTON_ID || title === "share location" || title === "change location") {
    await markCartThreadAwaitingVenue({
      threadId: opts.threadId,
      previousCollected: opts.previousCollected,
      collected: previous as Record<string, unknown>,
      customerName: previous.customerName,
    });
    const sent = await sendCartLocationRequest({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
    });
    return {
      handled: true,
      reply: sent.ok
        ? ""
        : "Please type the full venue name or address here.",
    };
  }

  return { handled: false, reply: "" };
}

export async function handleCartBookingLocationPin(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  pin: CartVenuePin;
}): Promise<{ handled: boolean; reply: string }> {
  const formatted = formatCartVenueLocation(opts.pin);
  if (!formatted) {
    return {
      handled: true,
      reply: "Could not read that location pin. Please tap Send location again, or type the full venue address.",
    };
  }

  const previous = readCollectedCartDetails(opts.previousCollected);
  const next: CollectedCartDetails = {
    ...previous,
    location: formatted.location,
    venueLat: formatted.latitude ?? undefined,
    venueLng: formatted.longitude ?? undefined,
    venueName: formatted.name ?? undefined,
    venueAddress: formatted.address ?? undefined,
    awaitingVenue: false,
    packageNotes: previous.packageNotes?.trim() ? previous.packageNotes : "none",
  };

  const booking = await latestCartBooking(opts.phone);
  const alreadyPaid = cartBookingBlocksNewQuote(booking?.status);
  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
    status: threadStatusAfterVenue(booking, !!previous.checkoutUrl),
  });
  await persistBookingVenue(opts.phone, formatted.location);

  const venueLabel = cartVenueConfirmationLabel({
    name: formatted.name,
    address: formatted.address,
    location: formatted.location,
  });
  const confirmation = cartVenueSavedReply(venueLabel);

  if (alreadyPaid || previous.quoteSent === true || previous.checkoutUrl) {
    return { handled: true, reply: confirmation };
  }

  if (!next.customerName || !next.eventDate || !next.cupSize || !next.cups) {
    return { handled: true, reply: confirmation };
  }

  const quoted = await sendCartQuotationWithCheckout({
    threadId: opts.threadId,
    phone: opts.phone,
    fromNumber: opts.fromNumber,
    previousCollected: opts.previousCollected,
    details: next,
  });
  return {
    handled: true,
    reply: quoted.reply || "",
  };
}

export async function handleCartTypedVenueIfAwaiting(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  text: string;
}): Promise<{ handled: boolean; reply?: string }> {
  const previous = readCollectedCartDetails(opts.previousCollected);
  if (previous.awaitingVenue !== true) return { handled: false };
  const venue = formatCartVenueText(opts.text);
  if (!venue) return { handled: false };
  if (/\?$/.test(venue) || /^(hi|hello|hey|salam)\b/i.test(venue)) return { handled: false };

  const next: CollectedCartDetails = {
    ...previous,
    location: venue,
    awaitingVenue: false,
    packageNotes: previous.packageNotes?.trim() ? previous.packageNotes : "none",
  };
  const booking = await latestCartBooking(opts.phone);
  const alreadyPaid = cartBookingBlocksNewQuote(booking?.status);
  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
    status: threadStatusAfterVenue(booking, !!previous.checkoutUrl),
  });
  await persistBookingVenue(opts.phone, venue);

  const confirmation = cartVenueSavedReply(venue);

  if (alreadyPaid || previous.quoteSent === true || previous.checkoutUrl) {
    return { handled: true, reply: confirmation };
  }

  if (!next.customerName || !next.eventDate || !next.cupSize || !next.cups) {
    return { handled: true, reply: confirmation };
  }

  const quoted = await sendCartQuotationWithCheckout({
    threadId: opts.threadId,
    phone: opts.phone,
    fromNumber: opts.fromNumber,
    previousCollected: opts.previousCollected,
    details: next,
  });
  return {
    handled: true,
    reply: quoted.reply || "",
  };
}

export async function handleCartQuoteFollowUpText(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  text: string;
  replyToWaId?: string;
  now?: Date;
}): Promise<{ handled: boolean; reply?: string }> {
  const previous = readCollectedCartDetails(opts.previousCollected);
  if (previous.quoteSent !== true && !previous.cups) return { handled: false };

  if (isCartDiscountRequest(opts.text)) {
    await sendCartQuoteActionButtons({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
      body: CART_DISCOUNT_HOLD_REPLY,
    });
    return { handled: true, reply: "" };
  }

  const edit = parseCartQuoteEdit(opts.text);
  if (!edit || !previous.eventDate || !previous.cupSize || !previous.cups || !previous.customerName) {
    return { handled: false };
  }

  const next: CollectedCartDetails = {
    ...previous,
    cups: edit.cups ?? previous.cups,
    requestedCups: edit.cups != null ? edit.requestedCups ?? edit.cups : previous.requestedCups,
    cupSize: edit.cupSize ?? previous.cupSize,
    discountRm: 0,
  };
  const quoted = await sendCartQuotationWithCheckout({
    threadId: opts.threadId,
    phone: opts.phone,
    fromNumber: opts.fromNumber,
    previousCollected: opts.previousCollected,
    details: next,
    replyToWaId: opts.replyToWaId,
    now: opts.now,
  });
  return { handled: true, reply: quoted.reply };
}
