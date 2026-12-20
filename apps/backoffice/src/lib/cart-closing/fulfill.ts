/**
 * Issue the PDF invoice + Stripe Checkout link after booking details are complete.
 * Shared by the conversational agent, Flow nfm_reply handler, and location pin handler.
 */
import {
  cartInvoiceCaption,
  missingCartBookingFields,
  stripCartWhatsAppCopy,
  type CartBookingDetails,
  type CartCupSize,
  cartBrandingFromNotes,
} from "@celsius/shared";
import { createCartCheckoutLink, fetchCartInvoicePdf } from "./checkout";
import { sendWhatsAppCloudPdf, describeWhatsAppSendError } from "@celsius/shared";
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
      stripCartWhatsAppCopy(opts.caption),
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

export async function fulfillCartBookingCheckout(opts: {
  phone: string;
  fromNumber: string;
  details: CartBookingDetails;
}): Promise<{ ok: true; reply: string; bookingId: string } | { ok: false; error: string }> {
  const missing = missingCartBookingFields(opts.details);
  if (missing.length) {
    return { ok: false, error: `Missing details. Need ${missing.join(", ")} before creating the invoice and checkout link.` };
  }
  try {
    const checkout = await createCartCheckoutLink({
      phone: opts.phone,
      customerName: opts.details.customerName,
      eventDate: opts.details.eventDate,
      eventTime: opts.details.eventTime,
      location: opts.details.location,
      cupSize: opts.details.cupSize as CartCupSize,
      cups: Number(opts.details.cups),
      packageNotes: opts.details.packageNotes,
      discountRm: opts.details.discountRm,
      branding: opts.details.branding === true || cartBrandingFromNotes(opts.details.packageNotes),
    });
    const pdfSent = await sendCartInvoicePdf({
      to: opts.phone,
      from: opts.fromNumber,
      bookingId: checkout.bookingId,
      caption: cartInvoiceCaption({
        invoiceNumber: checkout.invoiceNumber,
        paymentMode: checkout.paymentMode,
        amountDueNowRm: checkout.amountDueNowRm,
      }),
    });
    const payLine =
      checkout.paymentMode === "deposit"
        ? `Checkout link for RM ${checkout.amountDueNowRm.toFixed(2)} deposit: ${checkout.checkoutUrl}. Remaining balance RM ${checkout.remainingBalanceRm.toFixed(2)} is due 1 week (7 days) before the event.`
        : `Checkout link for full payment RM ${checkout.amountDueNowRm.toFixed(2)}: ${checkout.checkoutUrl}. This event is within 7 days, so full payment is required upfront.`;
    const reply = stripCartWhatsAppCopy(
      `${payLine} Invoice ${checkout.invoiceNumber} PDF ${pdfSent ? "sent" : "could not be sent, share the payment link anyway"}.`,
    );
    return { ok: true, reply, bookingId: checkout.bookingId };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
