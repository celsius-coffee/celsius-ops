import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { createCartDepositCheckout, upsertQuotedBooking } from "@/lib/cart-bookings";
import type { CartCupSize } from "@celsius/shared";

export const preferredRegion = "iad1";

/**
 * Create a Stripe Checkout link for the flat RM 100 coffee-cart deposit.
 * Called by the backoffice WhatsApp closing agent with CRON_SECRET.
 * Reuses STRIPE_SECRET_KEY already configured on this order app.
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
    };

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
      });
      bookingId = created.bookingId;
    }

    const checkout = await createCartDepositCheckout({ bookingId });
    return NextResponse.json({
      ok: true,
      bookingId,
      checkoutUrl: checkout.url,
      sessionId: checkout.sessionId,
      depositRm: 100,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[bookings/checkout]", message);
    const status = /STRIPE_SECRET_KEY/.test(message) ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
