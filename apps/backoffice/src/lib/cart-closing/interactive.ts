/**
 * Send WhatsApp Flow, reply buttons, and native location-request
 * messages for cart bookings.
 */
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import {
  CART_ADJUST_BUTTON_ID,
  CART_ADJUST_BUTTON_TITLE,
  CART_BOOKING_FLOW_CTA,
  CART_BOOKING_FLOW_MESSAGE_BODY,
  CART_BOOKING_FLOW_SCREEN,
  CART_EVENTS_HERO_IMAGE_URL,
  CART_FLOW_ADJUST_INTRO,
  CART_FLOW_DETAILS_INTRO,
  CART_LOCATION_REQUEST_BODY,
  CART_PROCEED_BUTTON_ID,
  CART_PROCEED_BUTTON_TITLE,
  CART_QUOTE_ACTIONS_BODY,
  WHATSAPP_REPLY_BUTTON_BODY_MAX,
  buildCartFlowPrefillData,
  cartFlowNavigateData,
  cartBookingFlowId,
  cartPayCtaLabel,
  cartQuotationBodyExceedsWhatsAppLimit,
  describeWhatsAppSendError,
  sendWhatsAppCloudCtaUrl,
  sendWhatsAppCloudFlow,
  sendWhatsAppCloudLocationRequest,
  sendWhatsAppCloudReplyButtons,
  stripCartWhatsAppCopy,
} from "@celsius/shared";
import { preserveCartTestFlags } from "./test-mode";

async function recordInteractiveSend(opts: {
  to: string;
  from: string;
  body: string;
  kind: "flow" | "location_request_message" | "cta_url" | "button";
  result: { ok: boolean; messageId?: string; status: number; error?: string; errorCode?: number };
}) {
  await recordOutboundMessage({
    waMessageId: opts.result.messageId,
    fromNumber: opts.from,
    toNumber: opts.to,
    type: "interactive",
    body: opts.body,
    status: opts.result.ok ? "sent" : "failed",
    raw: {
      agent: "cart-closing",
      interactive: opts.kind,
      error: opts.result.ok ? undefined : describeWhatsAppSendError(opts.result),
    },
  });
}

export async function sendCartBookingFlowMessage(opts: {
  to: string;
  from: string;
  replyToWaId?: string;
  body?: string;
  collected?: Record<string, unknown> | null;
  headerImage?: boolean;
  adjust?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const flowId = cartBookingFlowId();
  if (!flowId) {
    return { ok: false, error: "WhatsApp cart booking Flow is not configured. Continue in chat." };
  }
  const body = stripCartWhatsAppCopy(opts.body || CART_BOOKING_FLOW_MESSAGE_BODY);
  const prefill = buildCartFlowPrefillData({
    intro: opts.adjust ? CART_FLOW_ADJUST_INTRO : CART_FLOW_DETAILS_INTRO,
    customerName: typeof opts.collected?.customerName === "string" ? opts.collected.customerName : "",
    eventDate: typeof opts.collected?.eventDate === "string" ? opts.collected.eventDate : "",
    eventTime: typeof opts.collected?.eventTime === "string" ? opts.collected.eventTime : "",
    startTime: typeof opts.collected?.startTime === "string" ? opts.collected.startTime : "",
    location: typeof opts.collected?.location === "string" ? opts.collected.location : "",
    eventTypeId: typeof opts.collected?.eventTypeId === "string" ? opts.collected.eventTypeId : "",
    packageNotes: typeof opts.collected?.packageNotes === "string" ? opts.collected.packageNotes : "",
    cupSize: typeof opts.collected?.cupSize === "string" ? opts.collected.cupSize : "",
    cups: typeof opts.collected?.cups === "number" ? opts.collected.cups : null,
  });
  // Only keys declared on DETAILS. Empty dropdown/date values are omitted;
  // Meta rejects them with (#131009) Parameter value is not valid.
  const data = cartFlowNavigateData(prefill, CART_BOOKING_FLOW_SCREEN);
  const publishedPrefill = data
    ? {
        ...(typeof data.customer_name === "string" ? { customer_name: data.customer_name } : {}),
        ...(typeof data.venue_address === "string" ? { venue_address: data.venue_address } : {}),
      }
    : undefined;
  let result = await sendWhatsAppCloudFlow(opts.to, {
    flowId,
    body,
    cta: CART_BOOKING_FLOW_CTA,
    screen: CART_BOOKING_FLOW_SCREEN,
    flowToken: `cart-${opts.to.replace(/[^0-9]/g, "")}-${Date.now()}`,
    replyToWaId: opts.replyToWaId,
    ...(opts.headerImage ? { headerImageUrl: CART_EVENTS_HERO_IMAGE_URL } : {}),
    ...(data ? { data } : {}),
  });
  if (!result.ok && opts.headerImage) {
    result = await sendWhatsAppCloudFlow(opts.to, {
      flowId,
      body,
      cta: CART_BOOKING_FLOW_CTA,
      screen: CART_BOOKING_FLOW_SCREEN,
      flowToken: `cart-${opts.to.replace(/[^0-9]/g, "")}-${Date.now()}`,
      replyToWaId: opts.replyToWaId,
      ...(data ? { data } : {}),
    });
  }
  // Live Flow may still be the previous DETAILS schema (name + venue only).
  if (!result.ok && result.errorCode === 131009 && publishedPrefill && Object.keys(publishedPrefill).length) {
    result = await sendWhatsAppCloudFlow(opts.to, {
      flowId,
      body,
      cta: CART_BOOKING_FLOW_CTA,
      screen: CART_BOOKING_FLOW_SCREEN,
      flowToken: `cart-${opts.to.replace(/[^0-9]/g, "")}-${Date.now()}`,
      replyToWaId: opts.replyToWaId,
      ...(opts.headerImage ? { headerImageUrl: CART_EVENTS_HERO_IMAGE_URL } : {}),
      data: publishedPrefill,
    });
  }
  // Live Meta Flow published before the DETAILS/CUPS JSON still opens on BOOKING.
  // Navigating to DETAILS against that Flow is the 131009 seen on 21 Dec.
  if (!result.ok && result.errorCode === 131009) {
    result = await sendWhatsAppCloudFlow(opts.to, {
      flowId,
      body,
      cta: CART_BOOKING_FLOW_CTA,
      screen: "BOOKING",
      flowToken: `cart-${opts.to.replace(/[^0-9]/g, "")}-${Date.now()}`,
      replyToWaId: opts.replyToWaId,
      ...(opts.headerImage ? { headerImageUrl: CART_EVENTS_HERO_IMAGE_URL } : {}),
    });
  }
  await recordInteractiveSend({
    to: opts.to,
    from: opts.from,
    body,
    kind: "flow",
    result,
  });
  if (!result.ok) {
    console.error("[cart-closing] flow send failed:", describeWhatsAppSendError(result));
    return { ok: false, error: describeWhatsAppSendError(result) };
  }
  return { ok: true };
}

export async function sendCartLocationRequest(opts: {
  to: string;
  from: string;
  replyToWaId?: string;
  body?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const body = stripCartWhatsAppCopy(opts.body || CART_LOCATION_REQUEST_BODY);
  const result = await sendWhatsAppCloudLocationRequest(opts.to, body, {
    replyToWaId: opts.replyToWaId,
  });
  await recordInteractiveSend({
    to: opts.to,
    from: opts.from,
    body,
    kind: "location_request_message",
    result,
  });
  if (!result.ok) {
    console.error("[cart-closing] location request send failed:", describeWhatsAppSendError(result));
    return { ok: false, error: describeWhatsAppSendError(result) };
  }
  return { ok: true };
}

export async function sendCartPayCta(opts: {
  to: string;
  from: string;
  body: string;
  checkoutUrl: string;
  paymentMode: "deposit" | "full_payment";
  replyToWaId?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const body = stripCartWhatsAppCopy(opts.body);
  const result = await sendWhatsAppCloudCtaUrl(opts.to, {
    body,
    displayText: cartPayCtaLabel(opts.paymentMode),
    url: opts.checkoutUrl,
    replyToWaId: opts.replyToWaId,
  });
  await recordInteractiveSend({
    to: opts.to,
    from: opts.from,
    body,
    kind: "cta_url",
    result,
  });
  if (!result.ok) {
    console.error("[cart-closing] pay CTA send failed:", describeWhatsAppSendError(result));
    return { ok: false, error: describeWhatsAppSendError(result) };
  }
  return { ok: true };
}

export async function sendCartQuoteActionButtons(opts: {
  to: string;
  from: string;
  replyToWaId?: string;
  body?: string;
  headerDocument?: { mediaId: string; filename: string };
}): Promise<{ ok: boolean; error?: string; overflow?: boolean }> {
  const body = stripCartWhatsAppCopy(opts.body || CART_QUOTE_ACTIONS_BODY);
  if (cartQuotationBodyExceedsWhatsAppLimit(body)) {
    console.error(
      `[cart-closing] quotation body is ${body.length} characters, over WhatsApp's ${WHATSAPP_REPLY_BUTTON_BODY_MAX} limit.`,
    );
    return {
      ok: false,
      overflow: true,
      error: `Quotation body is ${body.length} characters, over WhatsApp's ${WHATSAPP_REPLY_BUTTON_BODY_MAX} character limit.`,
    };
  }
  const result = await sendWhatsAppCloudReplyButtons(opts.to, {
    body,
    buttons: [
      { id: CART_ADJUST_BUTTON_ID, title: CART_ADJUST_BUTTON_TITLE },
      { id: CART_PROCEED_BUTTON_ID, title: CART_PROCEED_BUTTON_TITLE },
    ],
    replyToWaId: opts.replyToWaId,
    ...(opts.headerDocument ? { headerDocument: opts.headerDocument } : {}),
  });
  await recordInteractiveSend({
    to: opts.to,
    from: opts.from,
    body,
    kind: "button",
    result,
  });
  if (!result.ok) {
    console.error("[cart-closing] quote action buttons send failed:", describeWhatsAppSendError(result));
    return { ok: false, error: describeWhatsAppSendError(result) };
  }
  return { ok: true };
}

export async function markCartThreadAwaitingVenue(opts: {
  threadId: string;
  previousCollected: unknown;
  collected: Record<string, unknown>;
  customerName?: string | null;
}): Promise<void> {
  await prisma.cartBookingThread.update({
    where: { id: opts.threadId },
    data: {
      collected: preserveCartTestFlags(opts.previousCollected, {
        ...opts.collected,
        awaitingVenue: true,
      }) as Prisma.InputJsonValue,
      customerName: opts.customerName ?? undefined,
      status: "quoted",
    },
  });
}
