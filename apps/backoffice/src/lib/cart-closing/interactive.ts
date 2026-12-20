/**
 * Send WhatsApp Flow and native location-request messages for cart bookings.
 */
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import {
  CART_BOOKING_FLOW_CTA,
  CART_BOOKING_FLOW_MESSAGE_BODY,
  CART_BOOKING_FLOW_SCREEN,
  CART_EVENTS_HERO_IMAGE_URL,
  CART_EVENTS_PHOTO_CAPTION,
  CART_LOCATION_REQUEST_BODY,
  cartBookingFlowId,
  describeWhatsAppSendError,
  sendWhatsAppCloudFlow,
  sendWhatsAppCloudImage,
  sendWhatsAppCloudLocationRequest,
  stripCartWhatsAppCopy,
} from "@celsius/shared";
import { preserveCartTestFlags } from "./test-mode";

async function recordInteractiveSend(opts: {
  to: string;
  from: string;
  body: string;
  kind: "flow" | "location_request_message";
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
}): Promise<{ ok: boolean; error?: string }> {
  const flowId = cartBookingFlowId();
  if (!flowId) {
    return { ok: false, error: "WhatsApp cart booking Flow is not configured. Continue in chat." };
  }
  const body = stripCartWhatsAppCopy(opts.body || CART_BOOKING_FLOW_MESSAGE_BODY);
  const result = await sendWhatsAppCloudFlow(opts.to, {
    flowId,
    body,
    cta: CART_BOOKING_FLOW_CTA,
    screen: CART_BOOKING_FLOW_SCREEN,
    flowToken: `cart-${opts.to}-${Date.now()}`,
    replyToWaId: opts.replyToWaId,
  });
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

export async function sendCartHeroPhoto(opts: {
  to: string;
  from: string;
  replyToWaId?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const caption = stripCartWhatsAppCopy(CART_EVENTS_PHOTO_CAPTION);
  const result = await sendWhatsAppCloudImage(opts.to, {
    link: CART_EVENTS_HERO_IMAGE_URL,
    caption,
    replyToWaId: opts.replyToWaId,
  });
  await recordOutboundMessage({
    waMessageId: result.messageId,
    fromNumber: opts.from,
    toNumber: opts.to,
    type: "image",
    body: caption,
    status: result.ok ? "sent" : "failed",
    raw: {
      agent: "cart-closing",
      image: CART_EVENTS_HERO_IMAGE_URL,
      error: result.ok ? undefined : describeWhatsAppSendError(result),
    },
  });
  if (!result.ok) {
    console.error("[cart-closing] cart photo send failed:", describeWhatsAppSendError(result));
    return { ok: false, error: describeWhatsAppSendError(result) };
  }
  return { ok: true };
}

export function customerAskedForCartPhoto(text: string): boolean {
  return /\b(look|looks|photo|picture|gambar|nampak|included|include|what's included|whats included|menu|pakej|package)\b/i.test(
    text,
  );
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
