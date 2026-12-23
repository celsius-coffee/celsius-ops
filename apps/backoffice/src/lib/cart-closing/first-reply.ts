/**
 * First WhatsApp reply for a coffee-cart enquiry: one Flow message with a
 * short greeting and the Get quotation button.
 */
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import {
  cartFirstEnquiryReply,
  describeWhatsAppSendError,
  isCartBookingFlowConfigured,
  sendWhatsAppCloudText,
  stripCartWhatsAppCopy,
} from "@celsius/shared";
import { sendCartBookingFlowMessage } from "./interactive";

export async function sendCartFirstEnquiry(opts: {
  to: string;
  from: string;
  replyToWaId?: string;
}): Promise<void> {
  const flowAvailable = isCartBookingFlowConfigured();
  const greeting = cartFirstEnquiryReply({ bookingFormAvailable: flowAvailable });

  if (flowAvailable) {
    const sent = await sendCartBookingFlowMessage({
      to: opts.to,
      from: opts.from,
      replyToWaId: opts.replyToWaId,
      body: greeting,
      headerImage: true,
    });
    if (sent.ok) return;
    console.error("[cart-closing] first-enquiry Flow send failed:", sent.error);
  } else {
    console.warn("[cart-closing] WHATSAPP_CART_BOOKING_FLOW_ID is unset; first enquiry has no Flow button");
  }

  const text = await sendWhatsAppCloudText(opts.to, stripCartWhatsAppCopy(greeting), {
    replyToWaId: opts.replyToWaId,
    previewUrl: false,
  });
  await recordOutboundMessage({
    waMessageId: text.messageId,
    fromNumber: opts.from,
    toNumber: opts.to,
    type: "text",
    body: greeting,
    status: text.ok ? "sent" : "failed",
    raw: {
      agent: "cart-closing",
      error: text.ok ? undefined : describeWhatsAppSendError(text),
    },
  });
}
