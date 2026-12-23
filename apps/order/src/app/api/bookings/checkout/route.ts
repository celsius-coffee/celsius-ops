import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { createCartCheckout, upsertQuotedBooking } from "@/lib/cart-bookings";
import type { CartCupSize } from "@celsius/shared";

export const preferredRegion = "iad1";

/**
 * Create a Stripe Checkout link for a coffee-cart booking.
 * Called by the backoffice WhatsApp closing agent with CRON_SECRET.
 *
 * The client must pass paymentMode (`deposit` | `full_payment`) and
 * unit_amount in sen. The server recalculates both from the locked pricing
 * table and the event date in Asia/Kuala_Lumpur, and rejects any mismatch.
 */
export async function POST(request: NextRequest) {
  const cronAuth = checkCronAuth(request.headers);
  if (!cronAuth.ok) {
    return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  }

  try {
    const body = (await request.json()) as {
      bookingId?: string;
      phone?: string;
      customerName?: string;
      eventDate?: string;
      eventTime?: string;
      location?: string;
      cupSize?: CartCupSize;
      cups?: number;
      packageNotes?: string;
      discountRm?: number;
      branding?: boolean;
      paymentMode?: string;
      unit_amount?: number;
      unitAmountSen?: number;
    };

    const paymentMode = body.paymentMode;
    const unitAmountSen = body.unit_amount ?? body.unitAmountSen;
    if (paymentMode !== "deposit" && paymentMode !== "full_payment") {
      return NextResponse.json(
        { error: "paymentMode must be deposit or full_payment" },
        { status: 400 },
      );
    }
    if (unitAmountSen == null || !Number.isFinite(Number(unitAmountSen))) {
      return NextResponse.json({ error: "unit_amount in sen is required" }, { status: 400 });
    }

    let bookingId = body.bookingId;
    if (!bookingId) {
      if (!body.phone || !body.cupSize || !body.cups) {
        return NextResponse.json({ error: "phone, cupSize and cups are required" }, { status: 400 });
      }
      const created = await upsertQuotedBooking({
        phone: body.phone,
        customerName: body.customerName,
        eventDate: body.eventDate,
        eventTime: body.eventTime,
        location: body.location,
        cupSize: body.cupSize,
        cups: body.cups,
        packageNotes: body.packageNotes,
        discountRm: 0,
        branding: body.branding,
      });
      bookingId = created.bookingId;
    }

    const checkout = await createCartCheckout({
      bookingId,
      paymentMode,
      unitAmountSen: Number(unitAmountSen),
    });
    return NextResponse.json({
      ok: true,
      bookingId,
      checkoutUrl: checkout.url,
      sessionId: checkout.sessionId,
      paymentMode: checkout.paymentMode,
      unit_amount: checkout.unitAmountSen,
      amountDueNowRm: checkout.amountDueNowRm,
      remainingBalanceRm: checkout.remainingBalanceRm,
      totalRm: checkout.totalRm,
      invoiceNumber: checkout.invoiceNumber,
      depositRm: checkout.depositRm,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[bookings/checkout]", message);
    const status = /STRIPE_SECRET_KEY/.test(message)
      ? 503
      : /must be|required|Missing details|does not match|in the past|calendar date/.test(message)
        ? 400
        : /already confirmed|already paid/.test(message)
          ? 409
          : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
