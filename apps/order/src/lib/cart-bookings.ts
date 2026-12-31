/**
 * Coffee-cart checkout + payment confirmation.
 *
 * Reuses the order app's existing Stripe account and env vars:
 *   STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
 *
 * Payment rule (Asia/Kuala_Lumpur):
 * - Event >= 7 days away: RM 100 deposit now; balance due 7 days before the event.
 * - Event < 7 days away: full payment upfront.
 *
 * Amounts are always recalculated from the locked pricing table.
 * Syafiq is notified only after Stripe confirms payment.
 *
 * Persistence uses the order app's existing Supabase service-role client
 * (this app does not carry Prisma / DATABASE_URL).
 */
import Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  CART_DEPOSIT_RM,
  CART_STATUS_AWAITING_BALANCE,
  CART_STATUS_AWAITING_DEPOSIT,
  CART_STATUS_AWAITING_FULL,
  CART_STATUS_DEPOSIT_PAID,
  CART_STATUS_PAID_IN_FULL,
  cartAmountPaidRm,
  cartBalanceReminderMessage,
  cartCheckoutKindFromMetadata,
  cartDepositPaidMessage,
  cartInvoiceNumber,
  cartPaidInFullMessage,
  cartPaidInvoiceCaption,
  stripCartWhatsAppCopy,
  confirmCartPaymentState,
  describeWhatsAppSendError,
  expectedCartCheckout,
  missingCartBookingFields,
  parseCartEventDate,
  planCartPayment,
  remainingCartBalanceRm,
  isCartCheckoutSessionPaid,
  cartBookingBlocksNewQuote,
  expirePreviousCheckoutSession,
  cartPaidPageState,
  matchCartCheckoutSessionForPaymentIntent,
  CART_PAID_PAGE_COPY,
  cartDiscountFromStoredTotal,
  cartDrinksFromNotes,
  cartOatMilkCupsFromNotes,
  clampCartDiscountRm,
  cartBrandingFromNotes,
  parseCartBrandingFlag,
  withCartBrandingNotes,
  selectCartBalanceReminders,
  sendWhatsAppCloudPdf,
  isWhatsAppUserId,
  phoneTypedInMessage,
  whatsAppAddress,
  whatsAppContactLabel,
  sendWhatsAppCloudTemplate,
  sendWhatsAppCloudText,
  sendWhatsAppCloudLocationRequest,
  cartVenueIsPending,
  CART_LOCATION_REQUEST_BODY,
  type CartCheckoutKind,
  type CartCupSize,
  type CartPaidPageState,
  type CartPaymentMode,
} from "@celsius/shared";
import {
  buildCartInvoicePdf,
  cartInvoiceFilename,
  type CartInvoiceKind,
} from "@celsius/shared/src/cart-booking-invoice";

export const SYAFIQ_NOTIFY_PHONE = (process.env.CART_BOOKING_NOTIFY_PHONE || "601137506488").replace(
  /[^0-9]/g,
  "",
);

export type BookingRow = {
  id: string;
  threadId: string;
  phone: string;
  customerName: string | null;
  eventDate: string | null;
  eventTime: string | null;
  location: string | null;
  cupSize: string | null;
  cups: number | null;
  packageNotes: string | null;
  perCupRm: number | string | null;
  drinksRm: number | string | null;
  eventChargeRm: number | string | null;
  totalRm: number | string | null;
  depositRm: number | string;
  amountDueNowRm: number | string | null;
  amountPaidRm: number | string | null;
  paymentType: string | null;
  invoiceNumber: string | null;
  stripeCheckoutSessionId: string | null;
  stripeBalanceCheckoutSessionId: string | null;
  checkoutUrl: string | null;
  balanceCheckoutUrl: string | null;
  status: string;
  paidAt: string | null;
  balancePaidAt: string | null;
  balanceReminderSentAt: string | null;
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

/** The number a customer typed in their enquiry, when WhatsApp does not show theirs. */
async function typedPhone(address: string): Promise<string | null> {
  if (!isWhatsAppUserId(address)) return null;
  const { data, error } = await getSupabaseAdmin()
    .from("WhatsAppMessage")
    .select("body")
    .eq("direction", "inbound")
    .eq("fromNumber", address)
    .ilike("body", "%Phone:%")
    .order("timestamp", { ascending: false })
    .limit(5);
  if (error) console.error("[cart-booking] typed phone not read:", error.message);
  for (const row of (data ?? []) as Array<{ body: string | null }>) {
    const phone = phoneTypedInMessage(row.body);
    if (phone) return phone;
  }
  return null;
}

function newId(): string {
  return crypto.randomUUID();
}

function num(value: number | string | null | undefined, fallback = 0): number {
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

async function getBooking(id: string): Promise<BookingRow | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.from("CartBooking").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as BookingRow | null) ?? null;
}

function requireCompleteBooking(booking: BookingRow): {
  cupSize: CartCupSize;
  cups: number;
  eventDate: string;
} {
  const missing = missingCartBookingFields({
    customerName: booking.customerName,
    eventDate: booking.eventDate,
    eventTime: booking.eventTime,
    location: booking.location,
    cupSize: booking.cupSize,
    cups: booking.cups,
    packageNotes: booking.packageNotes,
  });
  if (missing.length) {
    throw new Error(`Missing details before checkout: ${missing.join(", ")}`);
  }
  const eventDate = parseCartEventDate(booking.eventDate);
  if (!eventDate) throw new Error("Event date must be a real calendar date.");
  return {
    cupSize: booking.cupSize === "13oz" ? "13oz" : "7oz",
    cups: Number(booking.cups),
    eventDate,
  };
}

export async function buildBookingInvoicePdf(
  booking: BookingRow,
  kind: CartInvoiceKind,
): Promise<{ bytes: Uint8Array; filename: string; invoiceNumber: string }> {
  const complete = requireCompleteBooking(booking);
  const branding = cartBrandingFromNotes(booking.packageNotes);
  const oatMilkCups = cartOatMilkCupsFromNotes(booking.packageNotes);
  const listedPlan = planCartPayment(complete.cupSize, complete.cups, complete.eventDate, new Date(), 0, branding, oatMilkCups);
  const storedTotal = booking.totalRm != null ? num(booking.totalRm) : listedPlan.listedTotalRm;
  const discountRm = cartDiscountFromStoredTotal(listedPlan.listedTotalRm, storedTotal);
  const plan = planCartPayment(complete.cupSize, complete.cups, complete.eventDate, new Date(), discountRm, branding, oatMilkCups);
  const invoiceNumber = booking.invoiceNumber || cartInvoiceNumber(booking.id);
  const paid = cartAmountPaidRm(booking);
  const paymentMode: CartPaymentMode | "balance" =
    booking.paymentType === "full_payment" ? "full_payment" : plan.mode;
  const bytes = await buildCartInvoicePdf({
    kind,
    invoiceNumber,
    bookingRef: booking.id.slice(0, 8).toUpperCase(),
    customerName: booking.customerName || "Customer",
    phone: isWhatsAppUserId(booking.phone) ? (await typedPhone(booking.phone)) ?? "-" : booking.phone,
    eventDate: complete.eventDate,
    eventTime: booking.eventTime || "",
    venueAddress: booking.location || "",
    cupSize: complete.cupSize,
    cups: complete.cups,
    perCupRm: plan.quote.perCupRm,
    drinksRm: plan.quote.drinksRm,
    eventChargeRm: plan.quote.eventChargeRm,
    brandingRm: plan.quote.brandingRm,
    oatMilkCups: plan.quote.oatMilkCups,
    oatMilkRm: plan.quote.oatMilkRm,
    discountRm: plan.discountRm,
    totalRm: plan.totalRm,
    amountDueNowRm: num(booking.amountDueNowRm, plan.amountDueNowRm),
    amountPaidRm: paid,
    remainingBalanceRm:
      kind === "paid_invoice"
        ? 0
        : paid > 0
          ? remainingCartBalanceRm(plan.totalRm, paid)
          : plan.remainingBalanceRm,
    paymentMode: kind === "paid_invoice" && paid >= plan.totalRm ? "full_payment" : paymentMode,
    packageNotes: booking.packageNotes,
  });
  return { bytes, filename: cartInvoiceFilename(invoiceNumber, kind), invoiceNumber };
}

async function sendInvoicePdf(booking: BookingRow, kind: CartInvoiceKind, caption: string) {
  try {
    const invoice = await buildBookingInvoicePdf(booking, kind);
    const sent = await sendWhatsAppCloudPdf(
      booking.phone,
      invoice.bytes,
      invoice.filename,
      stripCartWhatsAppCopy(caption),
    );
    await recordOutbound(
      booking.phone,
      `[PDF] ${invoice.filename}`,
      sent.messageId,
      sent.ok ? "sent" : "failed",
      "document",
    );
    if (!sent.ok) {
      console.error("[cart-booking] invoice PDF send failed:", sent.error);
    }
    return invoice;
  } catch (e) {
    console.error("[cart-booking] invoice PDF failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function createCartCheckout(input: {
  bookingId: string;
  paymentMode?: string | null;
  unitAmountSen?: number | null;
  kind?: CartCheckoutKind;
}): Promise<{
  url: string;
  sessionId: string;
  paymentMode: CartCheckoutKind;
  unitAmountSen: number;
  amountDueNowRm: number;
  remainingBalanceRm: number;
  totalRm: number;
  invoiceNumber: string;
  depositRm: number;
}> {
  const booking = await getBooking(input.bookingId);
  if (!booking) throw new Error("Booking not found");
  if (booking.status === CART_STATUS_PAID_IN_FULL) throw new Error("Booking already paid in full");
  if (booking.status === CART_STATUS_DEPOSIT_PAID && input.kind !== "balance") {
    throw new Error("Deposit already paid");
  }

  const complete = requireCompleteBooking(booking);
  const expected = expectedCartCheckout({
    cupSize: complete.cupSize,
    cups: complete.cups,
    eventDate: complete.eventDate,
    paymentMode: input.kind === "balance" ? undefined : input.paymentMode,
    unitAmountSen: input.unitAmountSen,
    kind: input.kind === "balance" ? "balance" : undefined,
    totalRm: booking.totalRm != null ? num(booking.totalRm) : undefined,
    amountPaidRm: cartAmountPaidRm(booking) || undefined,
    discountRm:
      booking.totalRm != null
        ? cartDiscountFromStoredTotal(
            planCartPayment(
              complete.cupSize,
              complete.cups,
              complete.eventDate,
              new Date(),
              0,
              cartBrandingFromNotes(booking.packageNotes),
              cartOatMilkCupsFromNotes(booking.packageNotes),
            ).listedTotalRm,
            num(booking.totalRm),
          )
        : 0,
    branding: cartBrandingFromNotes(booking.packageNotes),
    oatMilkCups: cartOatMilkCupsFromNotes(booking.packageNotes),
  });

  if (input.kind !== "balance") {
    if (!input.paymentMode || !input.unitAmountSen) {
      throw new Error("paymentMode and unit_amount are required");
    }
  }

  const paymentMode = expected.paymentMode;
  const unitAmountSen = expected.unitAmountSen;
  const invoiceNumber = booking.invoiceNumber || cartInvoiceNumber(booking.id);
  const productName =
    paymentMode === "balance"
      ? "Celsius coffee cart remaining balance"
      : paymentMode === "full_payment"
        ? "Celsius coffee cart full payment"
        : "Celsius coffee cart booking deposit";
  const productDescription =
    paymentMode === "deposit"
      ? "Flat RM 100 deposit. Full balance payment is due 1 week (7 days) before the event."
      : paymentMode === "full_payment"
        ? "Full payment upfront. Events within 7 days require full payment."
        : "Remaining balance for the coffee cart booking.";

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
          unit_amount: unitAmountSen,
          product_data: {
            name: productName,
            description: productDescription,
          },
        },
      },
    ],
    metadata: {
      kind: "cart_booking",
      bookingId: booking.id,
      phone: booking.phone,
      paymentType: paymentMode,
      unitAmountSen: String(unitAmountSen),
    },
    payment_intent_data: {
      metadata: {
        kind: "cart_booking",
        bookingId: booking.id,
        phone: booking.phone,
        paymentType: paymentMode,
        unitAmountSen: String(unitAmountSen),
      },
    },
  });

  if (!session.url) throw new Error("Stripe did not return a Checkout URL");
  if (session.amount_total != null && session.amount_total !== unitAmountSen) {
    throw new Error("Stripe session amount did not match the locked checkout amount");
  }

  const previousSessionId =
    paymentMode === "balance" ? booking.stripeBalanceCheckoutSessionId : booking.stripeCheckoutSessionId;
  if (previousSessionId && previousSessionId !== session.id) {
    await expirePreviousCheckoutSession((id) => stripe.checkout.sessions.expire(id), previousSessionId);
  }

  const nextStatus =
    paymentMode === "balance"
      ? CART_STATUS_AWAITING_BALANCE
      : paymentMode === "full_payment"
        ? CART_STATUS_AWAITING_FULL
        : CART_STATUS_AWAITING_DEPOSIT;

  const supabase = getSupabaseAdmin();
  const update: Record<string, unknown> = {
    invoiceNumber,
    invoiceIssuedAt: new Date().toISOString(),
    paymentType: paymentMode === "balance" ? booking.paymentType || "deposit" : paymentMode,
    amountDueNowRm: paymentMode === "balance" ? unitAmountSen / 100 : expected.plan.amountDueNowRm,
    totalRm: expected.plan.totalRm,
    depositRm: expected.plan.depositRm || CART_DEPOSIT_RM,
    perCupRm: expected.plan.quote.perCupRm,
    drinksRm: expected.plan.quote.drinksRm,
    eventChargeRm: expected.plan.quote.eventChargeRm,
    eventDate: complete.eventDate,
    updatedAt: new Date().toISOString(),
    status: nextStatus,
  };
  if (paymentMode === "balance") {
    update.stripeBalanceCheckoutSessionId = session.id;
    update.balanceCheckoutUrl = session.url;
  } else {
    update.stripeCheckoutSessionId = session.id;
    update.checkoutUrl = session.url;
  }

  const { error: bookingErr } = await supabase.from("CartBooking").update(update).eq("id", booking.id);
  if (bookingErr) throw new Error(bookingErr.message);

  await supabase
    .from("CartBookingThread")
    .update({ status: nextStatus, updatedAt: new Date().toISOString() })
    .eq("id", booking.threadId);

  return {
    url: session.url,
    sessionId: session.id,
    paymentMode,
    unitAmountSen,
    amountDueNowRm: unitAmountSen / 100,
    remainingBalanceRm:
      paymentMode === "balance" ? 0 : expected.plan.remainingBalanceRm,
    totalRm: expected.plan.totalRm,
    invoiceNumber,
    depositRm: expected.plan.depositRm,
  };
}

/** @deprecated Use createCartCheckout. Kept so older call sites still typecheck during rollout. */
export async function createCartDepositCheckout(input: {
  bookingId: string;
}): Promise<{ url: string; sessionId: string }> {
  const booking = await getBooking(input.bookingId);
  if (!booking) throw new Error("Booking not found");
  const complete = requireCompleteBooking(booking);
  const branding = cartBrandingFromNotes(booking.packageNotes);
  const oatMilkCups = cartOatMilkCupsFromNotes(booking.packageNotes);
  const listedPlan = planCartPayment(complete.cupSize, complete.cups, complete.eventDate, new Date(), 0, branding, oatMilkCups);
  const discountRm =
    booking.totalRm != null
      ? cartDiscountFromStoredTotal(listedPlan.listedTotalRm, num(booking.totalRm))
      : 0;
  const plan = planCartPayment(complete.cupSize, complete.cups, complete.eventDate, new Date(), discountRm, branding, oatMilkCups);
  const checkout = await createCartCheckout({
    bookingId: input.bookingId,
    paymentMode: plan.mode,
    unitAmountSen: plan.unitAmountSen,
  });
  return { url: checkout.url, sessionId: checkout.sessionId };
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
  discountRm?: number | null;
  branding?: boolean | null;
}): Promise<{ bookingId: string; threadId: string }> {
  const missing = missingCartBookingFields(input);
  if (missing.length) {
    throw new Error(`Missing details before quoting: ${missing.join(", ")}`);
  }
  const phone = whatsAppAddress(input.phone);
  const supabase = getSupabaseAdmin();
  const { data: latestBooking, error: latestErr } = await supabase
    .from("CartBooking")
    .select("status")
    .eq("phone", phone)
    .order("createdAt", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (latestErr) throw new Error(latestErr.message);
  if (cartBookingBlocksNewQuote((latestBooking as { status?: string } | null)?.status)) {
    throw new Error("This booking is already confirmed and paid.");
  }
  const eventDate = parseCartEventDate(input.eventDate);
  if (!eventDate) throw new Error("Event date must be a real calendar date.");
  if (input.discountRm != null && Number(input.discountRm) > 100) {
    throw new Error("Discount cannot exceed RM 100.");
  }
  const branding = input.branding === true || cartBrandingFromNotes(input.packageNotes) || parseCartBrandingFlag(input.branding);
  const packageNotes = withCartBrandingNotes(input.packageNotes, branding);
  const plan = planCartPayment(
    input.cupSize,
    input.cups,
    eventDate,
    new Date(),
    clampCartDiscountRm(input.discountRm),
    branding,
    cartOatMilkCupsFromNotes(packageNotes),
  );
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
    .in("status", ["quoted", "awaiting_deposit", "awaiting_full_payment"])
    .order("createdAt", { ascending: false })
    .limit(1)
    .maybeSingle();

  const payload = {
    phone,
    customerName: input.customerName ?? null,
    eventDate,
    eventTime: input.eventTime ?? null,
    location: input.location ?? null,
    cupSize: plan.quote.cupSize,
    cups: plan.quote.cups,
    packageNotes,
    perCupRm: plan.quote.perCupRm,
    drinksRm: plan.quote.drinksRm,
    eventChargeRm: plan.quote.eventChargeRm,
    totalRm: plan.totalRm,
    depositRm: plan.depositRm || CART_DEPOSIT_RM,
    paymentType: plan.mode,
    amountDueNowRm: plan.amountDueNowRm,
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
    invoiceNumber: cartInvoiceNumber(bookingId),
    createdAt: now,
  });
  if (error) throw new Error(error.message);
  return { bookingId, threadId };
}

async function recordOutbound(
  to: string,
  body: string,
  messageId?: string,
  status = "sent",
  type = "text",
) {
  try {
    const supabase = getSupabaseAdmin();
    await supabase.from("WhatsAppMessage").insert({
      id: newId(),
      waMessageId: messageId ?? null,
      direction: "outbound",
      fromNumber: (process.env.WHATSAPP_DISPLAY_NUMBER || "").replace(/[^0-9]/g, ""),
      toNumber: whatsAppAddress(to),
      type,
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
  const clean = stripCartWhatsAppCopy(body);
  const result = await sendWhatsAppCloudText(to, clean);
  await recordOutbound(to, clean, result.messageId, result.ok ? "sent" : "failed");
  if (!result.ok) {
    const template =
      process.env.CART_BOOKING_BALANCE_TEMPLATE?.trim() ||
      process.env.CART_BOOKING_NOTIFY_TEMPLATE?.trim();
    if (template && (result.errorCode === 131047 || /24.?hour/i.test(result.error || ""))) {
      const tpl = await sendWhatsAppCloudTemplate(to, template, "en", [
        { type: "body", parameters: [{ type: "text", text: clean.slice(0, 900) }] },
      ]);
      await recordOutbound(to, `[template ${template}] ${clean}`, tpl.messageId, tpl.ok ? "sent" : "failed");
      if (tpl.ok) return { ok: true };
      return { ok: false, error: describeWhatsAppSendError(tpl) };
    }
    return { ok: false, error: describeWhatsAppSendError(result) };
  }
  return { ok: true };
}

async function bookingSummary(booking: BookingRow): Promise<string> {
  const paid = cartAmountPaidRm(booking);
  const total = num(booking.totalRm);
  return [
    booking.customerName ? `Name: ${booking.customerName}` : null,
    `Phone: ${whatsAppContactLabel(booking.phone, await typedPhone(booking.phone))}`,
    booking.eventDate ? `Date: ${booking.eventDate}` : null,
    booking.eventTime ? `Time: ${booking.eventTime}` : null,
    booking.location ? `Venue: ${booking.location}` : null,
    booking.cups ? `Cups: ${booking.cups} x ${booking.cupSize || "?"}` : null,
    booking.packageNotes && booking.packageNotes !== "none" ? `Package: ${booking.packageNotes}` : null,
    booking.totalRm != null ? `Quoted total: RM ${total.toFixed(2)}` : null,
    `Amount paid: RM ${paid.toFixed(2)}`,
    total ? `Remaining balance: RM ${remainingCartBalanceRm(total, paid).toFixed(2)}` : null,
    booking.invoiceNumber ? `Invoice: ${booking.invoiceNumber}` : null,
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
  const sessionPaid = isCartCheckoutSessionPaid(session);

  const booking = await getBooking(bookingId);
  if (!booking) {
    console.warn(`[cart-booking] paid session ${session.id} has unknown booking ${bookingId}`);
    return false;
  }

  const paymentType = cartCheckoutKindFromMetadata(session.metadata);
  const amountSen = session.amount_total ?? Number(session.metadata.unitAmountSen || 0);
  const decision = confirmCartPaymentState({
    booking,
    paymentType,
    amountSen,
    sessionPaid,
  });
  if (!decision.ok) {
    console.error(`[cart-booking] payment rejected for ${bookingId}: ${decision.reason}`);
    return false;
  }

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id ?? null;

  const supabase = getSupabaseAdmin();
  const now = new Date().toISOString();

  if (!decision.alreadySettled) {
    const patch: Record<string, unknown> = {
      status: decision.nextStatus,
      amountPaidRm: decision.amountPaidRm,
      stripePaymentIntentId: paymentIntentId,
      updatedAt: now,
    };
    if (paymentType === "balance") {
      patch.balancePaidAt = now;
      patch.stripeBalanceCheckoutSessionId = session.id;
    } else {
      patch.paidAt = now;
      patch.stripeCheckoutSessionId = session.id;
      patch.depositRm = paymentType === "deposit" ? CART_DEPOSIT_RM : 0;
    }
    if (decision.paidInFull) patch.balancePaidAt = booking.balancePaidAt || now;

    const { error } = await supabase.from("CartBooking").update(patch).eq("id", booking.id);
    if (error) throw new Error(error.message);
    await supabase
      .from("CartBookingThread")
      .update({ status: "booked", updatedAt: now })
      .eq("id", booking.threadId);
  }

  const fresh = (await getBooking(booking.id)) ?? booking;

  if (!fresh.customerNotifiedAt || (!decision.alreadySettled && paymentType === "balance")) {
    const remaining = remainingCartBalanceRm(num(fresh.totalRm), cartAmountPaidRm(fresh));
    const drinksChosen = cartDrinksFromNotes(fresh.packageNotes).length > 0;
    const customerMsg = decision.paidInFull
      ? cartPaidInFullMessage({ eventDate: fresh.eventDate, eventTime: fresh.eventTime, drinksChosen })
      : cartDepositPaidMessage({ remainingRm: remaining, eventDate: fresh.eventDate, drinksChosen });
    const sent = await sendAndRecord(fresh.phone, customerMsg);
    const invoiceKind: CartInvoiceKind = decision.paidInFull ? "paid_invoice" : "deposit_receipt";
    await sendInvoicePdf(fresh, invoiceKind, cartPaidInvoiceCaption(decision.paidInFull));
    if (cartVenueIsPending(fresh.location)) {
      const pin = await sendWhatsAppCloudLocationRequest(fresh.phone, CART_LOCATION_REQUEST_BODY);
      await recordOutbound(
        fresh.phone,
        CART_LOCATION_REQUEST_BODY,
        pin.messageId,
        pin.ok ? "sent" : "failed",
        "interactive",
      );
      if (!pin.ok) {
        console.error("[cart-booking] post-payment location request failed:", pin.error);
      }
    }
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
  if (!fresh.syafiqNotifiedAt || (!decision.alreadySettled && paymentType === "balance")) {
    const syafiqMsg = decision.paidInFull
      ? `Coffee cart booking confirmed (paid in full).\n\n` + (await bookingSummary(fresh))
      : `Coffee cart booking confirmed (deposit paid).\n\n` + (await bookingSummary(fresh));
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

function paymentIntentIdOf(value: string | { id?: string | null } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id ?? null;
}

export async function confirmCartBookingFromPaymentIntent(
  intent: Stripe.PaymentIntent,
): Promise<boolean> {
  if (intent.metadata?.kind !== "cart_booking" || !intent.metadata.bookingId) return false;
  const booking = await getBooking(intent.metadata.bookingId);
  if (!booking) return false;
  const stripe = getStripe();
  const listed = await stripe.checkout.sessions.list({ payment_intent: intent.id, limit: 10 });
  const match = matchCartCheckoutSessionForPaymentIntent({
    paymentIntentId: intent.id,
    bookingId: booking.id,
    sessions: listed.data.map((session) => ({
      id: session.id,
      paymentIntentId: paymentIntentIdOf(session.payment_intent),
      bookingId: session.metadata?.bookingId ?? null,
    })),
  });
  const matchedSession = match ? listed.data.find((session) => session.id === match.id) : undefined;
  if (matchedSession) return confirmCartBookingPayment(matchedSession);

  const candidateIds = [booking.stripeCheckoutSessionId, booking.stripeBalanceCheckoutSessionId].filter(
    (id): id is string => !!id,
  );
  for (const sessionId of candidateIds) {
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const sessionIntentId = paymentIntentIdOf(session.payment_intent);
    if (sessionIntentId === intent.id && session.metadata?.bookingId === booking.id) {
      return confirmCartBookingPayment(session);
    }
  }
  return false;
}

export async function readCartBookingPaidPage(sessionId: string | null | undefined): Promise<CartPaidPageState> {
  const id = sessionId?.trim();
  if (!id) return "unknown";
  try {
    const stripe = getStripe();
    const session = await stripe.checkout.sessions.retrieve(id);
    if (session.metadata?.kind !== "cart_booking") return "unknown";
    return cartPaidPageState({ sessionId: session.id, paymentStatus: session.payment_status });
  } catch (err) {
    console.error(
      "[cart-booking] paid page could not verify checkout session:",
      err instanceof Error ? err.message : err,
    );
    return "unknown";
  }
}

export { CART_PAID_PAGE_COPY };

export async function runCartBookingBalanceReminders(now = new Date()): Promise<{
  scanned: number;
  due: number;
  sent: number;
  skipped: number;
  failed: number;
  templateMissing: number;
}> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("CartBooking")
    .select("*")
    .in("status", [CART_STATUS_DEPOSIT_PAID, CART_STATUS_AWAITING_BALANCE])
    .is("balanceReminderSentAt", null);
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as BookingRow[];
  const due = selectCartBalanceReminders(rows, now);
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  let templateMissing = 0;

  for (const booking of due) {
    try {
      const remaining = remainingCartBalanceRm(num(booking.totalRm), cartAmountPaidRm(booking));
      if (remaining <= 0) {
        skipped += 1;
        continue;
      }
      const checkout = await createCartCheckout({
        bookingId: booking.id,
        kind: "balance",
        unitAmountSen: Math.round(remaining * 100),
      });
      const body = cartBalanceReminderMessage({
        customerName: booking.customerName,
        eventDate: booking.eventDate,
        remainingRm: remaining,
        checkoutUrl: checkout.url,
      });

      const result = await sendAndRecord(booking.phone, body);
      if (!result.ok) {
        const templateConfigured = !!(
          process.env.CART_BOOKING_BALANCE_TEMPLATE?.trim() ||
          process.env.CART_BOOKING_NOTIFY_TEMPLATE?.trim()
        );
        if (!templateConfigured) {
          templateMissing += 1;
          await recordOutbound(
            booking.phone,
            `[cart-inbox] Balance reminder could not be delivered (outside 24h window and no WhatsApp template configured). Checkout: ${checkout.url}`,
            undefined,
            "failed",
          );
          console.warn(
            `[cart-booking] balance reminder logged in cart inbox for ${booking.id}: template not configured`,
          );
        } else {
          failed += 1;
          console.error(`[cart-booking] balance reminder failed for ${booking.id}:`, result.error);
          continue;
        }
      } else {
        sent += 1;
      }

      const fresh = (await getBooking(booking.id)) ?? booking;
      await sendInvoicePdf(fresh, "quotation", "Updated invoice. Remaining balance is due 1 week before the event.");

      const stamp = new Date().toISOString();
      await supabase
        .from("CartBooking")
        .update({ balanceReminderSentAt: stamp, updatedAt: stamp })
        .eq("id", booking.id)
        .is("balanceReminderSentAt", null);
    } catch (e) {
      failed += 1;
      console.error(
        `[cart-booking] balance reminder error for ${booking.id}:`,
        e instanceof Error ? e.message : e,
      );
    }
  }

  return { scanned: rows.length, due: due.length, sent, skipped, failed, templateMissing };
}

export async function getCartBookingInvoicePdf(bookingId: string): Promise<{
  bytes: Uint8Array;
  filename: string;
} | null> {
  const booking = await getBooking(bookingId);
  if (!booking) return null;
  const paid = cartAmountPaidRm(booking);
  const kind: CartInvoiceKind =
    booking.status === CART_STATUS_PAID_IN_FULL
      ? "paid_invoice"
      : paid > 0
        ? "deposit_receipt"
        : "quotation";
  const invoice = await buildBookingInvoicePdf(booking, kind);
  return { bytes: invoice.bytes, filename: invoice.filename };
}
