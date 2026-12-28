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
  CART_PROCEED_BUTTON_ID,
  CART_SHARE_LOCATION_BUTTON_ID,
  buildCartDiscountHoldReply,
  buildCartPayCtaBody,
  buildCartSameQuoteReply,
  buildCartShortQuoteBody,
  cartBookingBlocksNewQuote,
  cartVenueConfirmationLabel,
  cartVenueForCheckout,
  cartVenueIsPending,
  cartVenueSavedReply,
  cartDrinksFromNotes,
  cartOatMilkCupsFromNotes,
  withCartMenuNotes,
  formatCartVenueLocation,
  formatCartVenueText,
  isCartDiscountRequest,
  looksLikeCartVenueText,
  mytYmd,
  parseCartEventDate,
  parseCartBookingFlowResponse,
  parseCartQuoteEdit,
  planCartPayment,
  quoteCartBooking,
  resolveCartQuoteCups,
  stripCartWhatsAppCopy,
  type CartBookingDetails,
  type CartCupSize,
  type CartPaymentMode,
  type CartVenuePin,
} from "@celsius/shared";
import { handOffCartThread } from "./handoff";
import { fulfillCartBookingCheckout, uploadCartQuotationPdf } from "./fulfill";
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
  checkoutCreatedAt?: string;
  bookingId?: string;
  quoteSent?: boolean;
  quoteSentAt?: string;
  termsSent?: boolean;
  termsSentAt?: string;
  quoteReminderSent?: boolean;
  depositReminderSent?: boolean;
  amountDueNowRm?: number;
  remainingBalanceRm?: number;
  invoiceNumber?: string;
};

export function readCollectedCartDetails(collected: unknown): CollectedCartDetails {
  return customerFacingCollected(collected) as CollectedCartDetails;
}

/** Stripe Checkout links die after 24 hours; replace them a little earlier. */
const CHECKOUT_FRESH_MS = 23 * 60 * 60 * 1000;

/**
 * True while the saved payment link can still be used: not expired, and still
 * asking for what the payment rule asks for today (a deposit turns into full
 * payment once the event is under 7 days away).
 */
export function cartCheckoutIsFresh(collected: CollectedCartDetails, now: Date = new Date()): boolean {
  if (
    !collected.checkoutUrl ||
    !collected.paymentMode ||
    collected.amountDueNowRm == null ||
    collected.remainingBalanceRm == null
  ) {
    return false;
  }
  const createdAt = new Date(collected.checkoutCreatedAt ?? collected.quoteSentAt ?? "").getTime();
  if (Number.isNaN(createdAt) || now.getTime() - createdAt >= CHECKOUT_FRESH_MS) return false;
  if (!collected.cupSize || !collected.cups || !collected.eventDate) return false;
  try {
    const plan = planCartPayment(
      collected.cupSize === "13oz" ? "13oz" : "7oz",
      Number(collected.requestedCups ?? collected.cups),
      collected.eventDate,
      now,
      0,
      collected.branding === true,
      cartOatMilkCupsFromNotes(collected.packageNotes),
    );
    return plan.mode === collected.paymentMode && plan.amountDueNowRm === collected.amountDueNowRm;
  } catch {
    return false;
  }
}

function cartEventDatePassed(eventDate: string | null | undefined, now: Date): boolean {
  const ymd = parseCartEventDate(eventDate, now);
  return !!ymd && ymd < mytYmd(now);
}

/** True when a new form leaves everything on the current quotation as it is. */
function cartQuoteUnchanged(previous: CollectedCartDetails, next: CollectedCartDetails, now: Date): boolean {
  if (previous.quoteSent !== true || !cartCheckoutIsFresh(previous, now)) return false;
  const key = (d: CollectedCartDetails) =>
    JSON.stringify([
      d.customerName ?? "",
      d.eventDate ?? "",
      d.eventTime ?? "",
      d.cupSize ?? "",
      resolveCartQuoteCups(Number(d.requestedCups ?? d.cups)),
      d.branding === true,
      cartVenueForCheckout(d.location) ?? "",
      (d.packageNotes ?? "none").trim(),
    ]);
  return key(previous) === key(next);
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
        cartOatMilkCupsFromNotes(normalized.packageNotes),
      )
    : null;
  const quote = plan?.quote
    ?? (normalized.cupSize && normalized.cups
      ? quoteCartBooking(
          normalized.cupSize === "13oz" ? "13oz" : "7oz",
          Number(normalized.requestedCups ?? normalized.cups),
          normalized.branding === true,
          cartOatMilkCupsFromNotes(normalized.packageNotes),
        )
      : null);
  const checkoutDetails: CollectedCartDetails = {
    ...normalized,
    cups: plan?.quote.cups ?? normalized.cups,
    location: cartVenueForCheckout(normalized.location),
    // Fewer cups can mean fewer oat milk cups: keep the notes at what is charged.
    packageNotes: withCartMenuNotes(normalized.packageNotes, { oatMilkCups: quote?.oatMilkCups ?? 0 }),
    discountRm: 0,
  };

  const fulfilled = await fulfillCartBookingCheckout({
    phone: opts.phone,
    fromNumber: opts.fromNumber,
    details: checkoutDetails,
  });

  const nowIso = (opts.now ?? new Date()).toISOString();
  const body = quote
    ? buildCartShortQuoteBody({
        quote,
        plan,
        checkoutError: fulfilled.ok ? null : fulfilled.error,
      })
    : "Please review the quotation.";

  if (!fulfilled.ok) {
    console.error("[cart-closing] quotation checkout failed:", fulfilled.error);
    await saveCollected({
      threadId: opts.threadId,
      previous: opts.previousCollected,
      // Drop the previous link and amounts: they belong to the old quotation.
      next: {
        ...checkoutDetails,
        checkoutUrl: undefined,
        checkoutCreatedAt: undefined,
        paymentMode: undefined,
        amountDueNowRm: undefined,
        remainingBalanceRm: undefined,
        quoteSent: true,
        quoteSentAt: nowIso,
        termsSent: false,
        termsSentAt: undefined,
        quoteReminderSent: false,
        depositReminderSent: false,
      },
      customerName: checkoutDetails.customerName,
    });
    await handOffCartThread({
      threadId: opts.threadId,
      reason: "The payment link could not be created for their quotation.",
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

  const headerDocument = await uploadCartQuotationPdf(fulfilled.bookingId);
  const next: CollectedCartDetails = {
    ...checkoutDetails,
    checkoutUrl: fulfilled.checkoutUrl,
    checkoutCreatedAt: nowIso,
    bookingId: fulfilled.bookingId,
    paymentMode: fulfilled.paymentMode,
    amountDueNowRm: fulfilled.amountDueNowRm,
    remainingBalanceRm: fulfilled.remainingBalanceRm,
    invoiceNumber: fulfilled.invoiceNumber,
    quoteSent: true,
    quoteSentAt: nowIso,
    termsSent: false,
    termsSentAt: undefined,
    quoteReminderSent: false,
    depositReminderSent: false,
    awaitingVenue: false,
  };
  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
    status: "quoted",
  });

  const sent = await sendCartQuoteActionButtons({
    to: opts.phone,
    from: opts.fromNumber,
    replyToWaId: opts.replyToWaId,
    body,
    ...(headerDocument ? { headerDocument } : {}),
  });

  if (!sent.ok && headerDocument) {
    const retry = await sendCartQuoteActionButtons({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
      body,
    });
    return {
      handled: true,
      reply: retry.ok ? "" : body,
      checkoutUrl: fulfilled.checkoutUrl,
    };
  }

  return {
    handled: true,
    reply: sent.ok ? "" : body,
    checkoutUrl: fulfilled.checkoutUrl,
  };
}

export async function sendCartProceedPayment(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  replyToWaId?: string;
  now?: Date;
}): Promise<{ handled: boolean; reply: string }> {
  const previous = readCollectedCartDetails(opts.previousCollected);
  const existing = await latestCartBooking(opts.phone);
  if (cartBookingBlocksNewQuote(existing?.status)) {
    return { handled: true, reply: CART_ALREADY_PAID_REPLY };
  }

  const now = opts.now ?? new Date();
  if (cartEventDatePassed(previous.eventDate, now)) {
    return {
      handled: true,
      reply: "The event date on this quotation has passed. Tap Adjust on the quotation to pick a new date.",
    };
  }

  let checkoutUrl = previous.checkoutUrl;
  let checkoutCreatedAt = previous.checkoutCreatedAt;
  let paymentMode = previous.paymentMode;
  let amountDueNowRm = previous.amountDueNowRm;
  let remainingBalanceRm = previous.remainingBalanceRm;
  let bookingId = previous.bookingId;
  let invoiceNumber = previous.invoiceNumber;

  if (
    !checkoutUrl ||
    !paymentMode ||
    amountDueNowRm == null ||
    remainingBalanceRm == null ||
    !cartCheckoutIsFresh(previous, now)
  ) {
    const quoted = await fulfillCartBookingCheckout({
      phone: opts.phone,
      fromNumber: opts.fromNumber,
      details: previous,
    });
    if (!quoted.ok) {
      await handOffCartThread({
        threadId: opts.threadId,
        reason: "They tapped Proceed, but the payment link could not be created.",
      });
      return {
        handled: true,
        reply: "The payment link could not be created yet. We will follow up shortly.",
      };
    }
    checkoutUrl = quoted.checkoutUrl;
    checkoutCreatedAt = now.toISOString();
    paymentMode = quoted.paymentMode;
    amountDueNowRm = quoted.amountDueNowRm;
    remainingBalanceRm = quoted.remainingBalanceRm;
    bookingId = quoted.bookingId;
    invoiceNumber = quoted.invoiceNumber;
  }

  const nowIso = now.toISOString();
  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next: {
      ...previous,
      checkoutUrl,
      checkoutCreatedAt,
      bookingId,
      paymentMode,
      amountDueNowRm,
      remainingBalanceRm,
      invoiceNumber,
      termsSent: true,
      termsSentAt: previous.termsSentAt ?? nowIso,
    },
    customerName: previous.customerName,
    status: paymentMode === "full_payment" ? "awaiting_full_payment" : "awaiting_deposit",
  });

  const payBody = buildCartPayCtaBody({
    paymentMode,
    amountDueNowRm,
    remainingBalanceRm,
  });
  const pay = await sendCartPayCta({
    to: opts.phone,
    from: opts.fromNumber,
    body: payBody,
    checkoutUrl,
    paymentMode,
    replyToWaId: opts.replyToWaId,
  });
  return {
    handled: true,
    reply: pay.ok ? "" : `${payBody}\n${checkoutUrl}`,
  };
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
  // The menu is optional on the form: blank keeps what they already told us.
  const keptDrinks = parsed.drinks.length ? [] : cartDrinksFromNotes(previous.packageNotes);
  const keptOatMilk = parsed.oatMilkCups == null ? cartOatMilkCupsFromNotes(previous.packageNotes) : 0;
  const menuNotes =
    keptDrinks.length || keptOatMilk
      ? withCartMenuNotes(parsed.details.packageNotes, {
          ...(keptDrinks.length ? { drinks: keptDrinks } : {}),
          ...(keptOatMilk ? { oatMilkCups: keptOatMilk } : {}),
        })
      : parsed.details.packageNotes ?? "none";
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
    packageNotes: menuNotes,
    branding: parsed.details.branding === true,
    location: parsed.details.location ?? previous.location,
    discountRm: 0,
    awaitingVenue: cartVenueIsPending(parsed.details.location ?? previous.location),
  };

  if (
    cartQuoteUnchanged(previous, next, opts.now ?? new Date()) &&
    !cartBookingBlocksNewQuote((await latestCartBooking(opts.phone))?.status)
  ) {
    await saveCollected({
      threadId: opts.threadId,
      previous: opts.previousCollected,
      next: { ...previous, requestedCups: next.requestedCups },
      customerName: previous.customerName,
      status: previous.termsSent === true
        ? previous.paymentMode === "full_payment" ? "awaiting_full_payment" : "awaiting_deposit"
        : "quoted",
    });
    const body = buildCartSameQuoteReply(parsed.plan.quote);
    const sent = await sendCartQuoteActionButtons({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
      body,
    });
    return {
      handled: true,
      reply: sent.ok ? "" : body,
      sendLocationRequest: false,
      checkoutUrl: previous.checkoutUrl ?? null,
    };
  }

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
      adjust: true,
    });
    return {
      handled: true,
      reply: sent.ok
        ? ""
        : "Please type the detail you want to change, for example 150 cups or 13 oz.",
    };
  }

  if (id === CART_PROCEED_BUTTON_ID || title === "proceed") {
    return sendCartProceedPayment({
      threadId: opts.threadId,
      phone: opts.phone,
      fromNumber: opts.fromNumber,
      previousCollected: opts.previousCollected,
      replyToWaId: opts.replyToWaId,
    });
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
  // After a quotation the form already collected the venue. A typed question
  // such as "Boleh murah lagi ke" must never be saved as the venue.
  if (previous.quoteSent === true) return { handled: false };
  if (!looksLikeCartVenueText(opts.text)) return { handled: false };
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

  if (alreadyPaid || previous.checkoutUrl) {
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
    const totalRm =
      previous.cupSize && previous.cups && previous.eventDate
        ? planCartPayment(
            previous.cupSize === "13oz" ? "13oz" : "7oz",
            Number(previous.requestedCups ?? previous.cups),
            previous.eventDate,
            opts.now ?? new Date(),
            0,
            previous.branding === true,
            cartOatMilkCupsFromNotes(previous.packageNotes),
          ).totalRm
        : 0;
    const body =
      totalRm > 0
        ? buildCartDiscountHoldReply({
            customerName: previous.customerName,
            totalRm,
            eventDate: previous.eventDate,
          })
        : CART_DISCOUNT_HOLD_REPLY;
    await sendCartQuoteActionButtons({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
      body,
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
