/**
 * Issue the PDF invoice + Stripe Checkout link after booking details are complete
 * enough to price. Venue may still be pending at quotation time.
 * Shared by the conversational agent, Flow nfm_reply handler, and location pin handler.
 */
import {
  cartVenueForCheckout,
  missingCartBookingFields,
  type CartBookingDetails,
  type CartCupSize,
  cartBrandingFromNotes,
} from "@celsius/shared";
import { createCartCheckoutLink, fetchCartInvoicePdf } from "./checkout";
import { sendWhatsAppCloudPdf, describeWhatsAppSendError, uploadWhatsAppCloudMedia } from "@celsius/shared";
import { recordOutboundMessage } from "@/lib/whatsapp-store";

export async function sendCartInvoicePdf(opts: {
  to: string;
  from: string;
  bookingId: string;
  caption: string;
}): Promise<boolean> {
  try {
    const invoice = await fetchCartInvoicePdf(opts.bookingId);
    const result = await sendWhatsAppCloudPdf(
      opts.to,
      invoice.bytes,
      invoice.filename,
      opts.caption,
    );
    await recordOutboundMessage({
      waMessageId: result.messageId,
      fromNumber: opts.from,
      toNumber: opts.to,
      type: "document",
      body: `[PDF] ${invoice.filename}`,
      status: result.ok ? "sent" : "failed",
      raw: {
        agent: "cart-closing",
        bookingId: opts.bookingId,
        error: result.ok ? undefined : describeWhatsAppSendError(result),
      },
    });
    if (!result.ok) {
      console.error("[cart-closing] invoice PDF send failed:", describeWhatsAppSendError(result));
    }
    return result.ok;
  } catch (e) {
    console.error("[cart-closing] invoice PDF failed:", e instanceof Error ? e.message : e);
    return false;
  }
}

export async function uploadCartQuotationPdf(bookingId: string): Promise<{
  mediaId: string;
  filename: string;
} | null> {
  try {
    const invoice = await fetchCartInvoicePdf(bookingId);
    const uploaded = await uploadWhatsAppCloudMedia(invoice.bytes, "application/pdf", invoice.filename);
    if (!uploaded.ok || !uploaded.mediaId) {
      console.error("[cart-closing] quotation PDF upload failed:", uploaded.error);
      return null;
    }
    return { mediaId: uploaded.mediaId, filename: invoice.filename };
  } catch (e) {
    console.error("[cart-closing] quotation PDF upload failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function fulfillCartBookingCheckout(opts: {
  phone: string;
  fromNumber: string;
  details: CartBookingDetails;
}): Promise<
  | {
      ok: true;
      reply: string;
      bookingId: string;
      checkoutUrl: string;
      paymentMode: "deposit" | "full_payment";
      amountDueNowRm: number;
      remainingBalanceRm: number;
      invoiceNumber: string;
      pdfSent: boolean;
    }
  | { ok: false; error: string }
> {
  const details = {
    ...opts.details,
    location: cartVenueForCheckout(opts.details.location),
    packageNotes: opts.details.packageNotes?.trim() ? opts.details.packageNotes : "none",
  };
  const missing = missingCartBookingFields(details);
  if (missing.length) {
    const error = `Missing details. Need ${missing.join(", ")} before creating the invoice and checkout link.`;
    console.error("[cart-closing] checkout skipped:", error);
    return { ok: false, error };
  }
  try {
    const checkout = await createCartCheckoutLink({
      phone: opts.phone,
      customerName: details.customerName,
      eventDate: details.eventDate,
      eventTime: details.eventTime,
      location: details.location,
      cupSize: details.cupSize as CartCupSize,
      cups: Number(details.cups),
      packageNotes: details.packageNotes,
      discountRm: 0,
      branding: details.branding === true || cartBrandingFromNotes(details.packageNotes),
    });
    if (!checkout.checkoutUrl) {
      const error = "Stripe Checkout did not return a payment URL.";
      console.error("[cart-closing] checkout skipped:", error);
      return { ok: false, error };
    }
    return {
      ok: true,
      reply: "",
      bookingId: checkout.bookingId,
      checkoutUrl: checkout.checkoutUrl,
      paymentMode: checkout.paymentMode,
      amountDueNowRm: checkout.amountDueNowRm,
      remainingBalanceRm: checkout.remainingBalanceRm,
      invoiceNumber: checkout.invoiceNumber,
      pdfSent: false,
    };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error("[cart-closing] checkout failed:", error);
    return { ok: false, error };
  }
}
