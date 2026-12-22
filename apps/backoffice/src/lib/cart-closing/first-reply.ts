/**
 * First WhatsApp reply for a coffee-cart enquiry: hero photo, greeting with
 * the live booking page, and the Book Coffee Cart Flow button.
 */
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import {
  CART_EVENTS_HERO_IMAGE_URL,
  cartFirstEnquiryReply,
  describeWhatsAppSendError,
  isCartBookingFlowConfigured,
  sendWhatsAppCloudImage,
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

  const image = await sendWhatsAppCloudImage(opts.to, {
    link: CART_EVENTS_HERO_IMAGE_URL,
    caption: greeting,
    replyToWaId: opts.replyToWaId,
  });
  await recordOutboundMessage({
    waMessageId: image.messageId,
    fromNumber: opts.from,
    toNumber: opts.to,
    type: "image",
    body: greeting,
    status: image.ok ? "sent" : "failed",
    raw: {
      agent: "cart-closing",
      image: CART_EVENTS_HERO_IMAGE_URL,
      error: image.ok ? undefined : describeWhatsAppSendError(image),
    },
  });
  if (!image.ok) {
    console.error("[cart-closing] hero photo send failed:", describeWhatsAppSendError(image));
    const text = await sendWhatsAppCloudText(opts.to, stripCartWhatsAppCopy(greeting), {
      replyToWaId: opts.replyToWaId,
      previewUrl: true,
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

  if (flowAvailable) {
    const sent = await sendCartBookingFlowMessage({
      to: opts.to,
      from: opts.from,
      replyToWaId: opts.replyToWaId,
    });
    if (!sent.ok) {
      console.error("[cart-closing] first-enquiry Flow send failed:", sent.error);
    }
  } else {
    console.warn("[cart-closing] WHATSAPP_CART_BOOKING_FLOW_ID is unset; first enquiry has no Flow button");
  }
}
