/**
 * Coffee-cart deposit checkout + payment confirmation.
 *
 * Reuses the order app's existing Stripe account and env vars:
 *   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
 * Deposit is a flat RM 100. Syafiq is notified only after Stripe confirms payment.
 *
 * Persistence uses the order app's existing Supabase service-role client
 * (this app does not carry Prisma / DATABASE_URL).
 */
import Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  CART_DEPOSIT_RM,
  describeWhatsAppSendError,
  quoteCartBooking,
  sendWhatsAppCloudTemplate,
  sendWhatsAppCloudText,
  type CartCupSize,
} from "@celsius/shared";

export const SYAFIQ_NOTIFY_PHONE = (process.env.CART_BOOKING_NOTIFY_PHONE || "601137506488").replace(
  /[^0-9]/g,
  "",
);

type BookingRow = {
  id: string;
  threadId: string;
  phone: string;
  customerName: string | null;
  eventDate: string | null;
  eventTime: string | null;
  location: string | null;
  cupSize: string | null;
  cups: number | null;
  totalRm: number | string | null;
  depositRm: number | string;
  stripeCheckoutSessionId: string | null;
  status: string;
  customerNotifiedAt: string | null;
  syafiqNotifiedAt: string | null;
};

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  return new Stripe(key, { apiVersion: "2026-03-25.dahlia" });
}

export function orderBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_BASE_URL || "https://order.celsiuscoffee.com").replace(/\/$/, "");
}

function digits(phone: string): string {
  return phone.replace(/[^0-9]/g, "");
}

function newId(): string {
  return crypto.randomUUID();
}

async function getBooking(id: string): Promise<BookingRow | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("CartBooking").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as BookingRow | null) ?? null;
}

export async function createCartDepositCheckout(input: {
  bookingId: string;
}): Promise<{ url: string; sessionId: string }> {
  const booking = await getBooking(input.bookingId);
  if (!booking) throw new Error("Booking not found");
  if (booking.status === "paid") throw new Error("Booking already paid");
  if (Number(booking.depositRm) !== CART_DEPOSIT_RM) {
    throw new Error("Deposit must be a flat RM 100");
  }

  const stripe = getStripe();
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    currency: "myr",
    success_url: `${orderBaseUrl()}/bookings/paid?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${orderBaseUrl()}/bookings/cancelled`,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "myr",
          unit_amount: CART_DEPOSIT_RM * 100,
          product_data: {
            name: "Celsius coffee cart booking deposit",
            description: "Flat RM 100 deposit to lock the event booking",
          },
        },
      },
    ],
    metadata: {
      kind: "cart_booking",
      bookingId: booking.id,
      phone: booking.phone,
    },
    payment_intent_data: {
      metadata: {
        kind: "cart_booking",
        bookingId: booking.id,
        phone: booking.phone,
      },
    },
  });

  if (!session.url) throw new Error("Stripe did not return a Checkout URL");

  const supabase = getSupabaseAdmin();
  const { error: bookingErr } = await supabase
    .from("CartBooking")
    .update({
      stripeCheckoutSessionId: session.id,
      checkoutUrl: session.url,
      status: "awaiting_deposit",
      depositRm: CART_DEPOSIT_RM,
      updatedAt: new Date().toISOString(),
    })
    .eq("id", booking.id);
  if (bookingErr) throw new Error(bookingErr.message);

  await supabase
    .from("CartBookingThread")
    .update({ status: "awaiting_deposit", updatedAt: new Date().toISOString() })
    .eq("id", booking.threadId);

  return { url: session.url, sessionId: session.id };
}

export async function upsertQuotedBooking(input: {
  phone: string;
  customerName?: string | null;
  eventDate?: string | null;
  eventTime?: string | null;
  location?: string | null;
  cupSize: CartCupSize;
  cups: number;
  packageNotes?: string | null;
}): Promise<{ bookingId: string; threadId: string }> {
  const phone = digits(input.phone);
  const quote = quoteCartBooking(input.cupSize, input.cups);
  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();

  const { data: existingThread } = await supabase
    .from("CartBookingThread")
    .select("id")
    .eq("phone", phone)
    .maybeSingle();

  let threadId = (existingThread as { id?: string } | null)?.id;
  if (!threadId) {
    threadId = newId();
    const { error } = await supabase.from("CartBookingThread").insert({
      id: threadId,
      phone,
      customerName: input.customerName ?? null,
      collected: input,
      status: "quoted",
      createdAt: now,
      updatedAt: now,
    });
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase
      .from("CartBookingThread")
      .update({
        customerName: input.customerName ?? undefined,
        collected: input,
        status: "quoted",
        updatedAt: now,
      })
      .eq("id", threadId);
    if (error) throw new Error(error.message);
  }

  const { data: existingBooking } = await supabase
    .from("CartBooking")
    .select("id")
    .eq("threadId", threadId)
    .in("status", ["quoted", "awaiting_deposit"])
    .order("createdAt", { ascending: false })
    .limit(1)
    .maybeSingle();

  const payload = {
    phone,
    customerName: input.customerName ?? null,
    eventDate: input.eventDate ?? null,
    eventTime: input.eventTime ?? null,
    location: input.location ?? null,
    cupSize: quote.cupSize,
    cups: quote.cups,
    packageNotes: input.packageNotes ?? null,
    perCupRm: quote.perCupRm,
    drinksRm: quote.drinksRm,
    eventChargeRm: quote.eventChargeRm,
    totalRm: quote.totalRm,
    depositRm: CART_DEPOSIT_RM,
    status: "quoted",
    updatedAt: now,
  };

  const existingId = (existingBooking as { id?: string } | null)?.id;
  if (existingId) {
    const { error } = await supabase.from("CartBooking").update(payload).eq("id", existingId);
    if (error) throw new Error(error.message);
    return { bookingId: existingId, threadId };
  }

  const bookingId = newId();
  const { error } = await supabase.from("CartBooking").insert({
    id: bookingId,
    threadId,
    ...payload,
    createdAt: now,
  });
  if (error) throw new Error(error.message);
  return { bookingId, threadId };
}

async function recordOutbound(to: string, body: string, messageId?: string, status = "sent") {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from("WhatsAppMessage").insert({
      id: newId(),
      waMessageId: messageId ?? null,
      direction: "outbound",
      fromNumber: (process.env.WHATSAPP_DISPLAY_NUMBER || "").replace(/[^0-9]/g, ""),
      toNumber: digits(to),
      type: "text",
      body,
      status,
      raw: { source: "cart_booking_payment" },
      timestamp: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    });
  } catch (e) {
    console.warn("[cart-booking] outbound persist skipped", e);
  }
}

async function sendAndRecord(to: string, body: string): Promise<{ ok: boolean; error?: string }> {
  const result = await sendWhatsAppCloudText(to, body);
  await recordOutbound(to, body, result.messageId, result.ok ? "sent" : "failed");
  if (!result.ok) {
    const template = process.env.CART_BOOKING_NOTIFY_TEMPLATE?.trim();
    if (template && (result.errorCode === 131047 || /24.?hour/i.test(result.error || ""))) {
      const tpl = await sendWhatsAppCloudTemplate(to, template, "en", [
        { type: "body", parameters: [{ type: "text", text: body.slice(0, 900) }] },
      ]);
      await recordOutbound(to, `[template ${template}] ${body}`, tpl.messageId, tpl.ok ? "sent" : "failed");
      if (tpl.ok) return { ok: true };
      return { ok: false, error: describeWhatsAppSendError(tpl) };
    }
    return { ok: false, error: describeWhatsAppSendError(result) };
  }
  return { ok: true };
}

function bookingSummary(booking: BookingRow): string {
  return [
    booking.customerName ? `Name: ${booking.customerName}` : null,
    `Phone: +${booking.phone}`,
    booking.eventDate ? `Date: ${booking.eventDate}` : null,
    booking.eventTime ? `Time: ${booking.eventTime}` : null,
    booking.location ? `Location: ${booking.location}` : null,
    booking.cups ? `Cups: ${booking.cups} x ${booking.cupSize || "?"}` : null,
    booking.totalRm != null ? `Quoted total: RM ${Number(booking.totalRm).toFixed(2)}` : null,
    `Deposit paid: RM ${Number(booking.depositRm).toFixed(2)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Confirm a paid Stripe Checkout session. Idempotent. Notifies the customer
 * and Syafiq ONLY here, after payment is confirmed. Never called for leads.
 */
export async function confirmCartBookingPayment(session: Stripe.Checkout.Session): Promise<boolean> {
  if (session.metadata?.kind !== "cart_booking") return false;
  const bookingId = session.metadata.bookingId;
  if (!bookingId) return false;
  if (session.payment_status !== "paid" && session.status !== "complete") return false;

  const booking = await getBooking(bookingId);
  if (!booking) {
    console.warn(`[cart-booking] paid session ${session.id} has unknown booking ${bookingId}`);
    return false;
  }

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();

  if (booking.status !== "paid") {
    const { error } = await supabase
      .from("CartBooking")
      .update({
        status: "paid",
        paidAt: now,
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
        depositRm: CART_DEPOSIT_RM,
        updatedAt: now,
      })
      .eq("id", booking.id);
    if (error) throw new Error(error.message);
    await supabase
      .from("CartBookingThread")
      .update({ status: "booked", updatedAt: now })
      .eq("id", booking.threadId);
  }

  const fresh = (await getBooking(booking.id)) ?? booking;

  if (!fresh.customerNotifiedAt) {
    const customerMsg =
      `Payment received, thank you! Your Celsius coffee cart booking is locked with the RM 100 deposit.\n\n` +
      bookingSummary(fresh) +
      `\n\nWe'll see you at the event.`;
    const sent = await sendAndRecord(fresh.phone, customerMsg);
    if (sent.ok) {
      await supabase
        .from("CartBooking")
        .update({ customerNotifiedAt: now, updatedAt: now })
        .eq("id", fresh.id);
    } else {
      console.error("[cart-booking] customer payment ack failed:", sent.error);
    }
  }

  // Syafiq is notified only after Stripe payment is confirmed. Never on leads.
  if (!fresh.syafiqNotifiedAt) {
    const syafiqMsg = `Coffee cart booking confirmed (deposit paid).\n\n` + bookingSummary(fresh);
    const sent = await sendAndRecord(SYAFIQ_NOTIFY_PHONE, syafiqMsg);
    if (sent.ok) {
      await supabase
        .from("CartBooking")
        .update({ syafiqNotifiedAt: now, updatedAt: now })
        .eq("id", fresh.id);
    } else {
      console.error("[cart-booking] Syafiq notify failed:", sent.error);
    }
  }

  return true;
}

export async function confirmCartBookingFromPaymentIntent(
  intent: Stripe.PaymentIntent,
): Promise<boolean> {
  if (intent.metadata?.kind !== "cart_booking" || !intent.metadata.bookingId) return false;
  const booking = await getBooking(intent.metadata.bookingId);
  if (!booking?.stripeCheckoutSessionId) return false;
  const stripe = getStripe();
  const session = await stripe.checkout.sessions.retrieve(booking.stripeCheckoutSessionId);
  return confirmCartBookingPayment(session);
}
