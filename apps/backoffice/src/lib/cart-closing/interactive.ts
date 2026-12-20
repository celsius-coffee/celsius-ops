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
  CART_LOCATION_REQUEST_BODY,
  cartBookingFlowId,
  describeWhatsAppSendError,
  sendWhatsAppCloudFlow,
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
