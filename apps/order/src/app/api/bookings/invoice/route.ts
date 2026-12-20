import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { getCartBookingInvoicePdf } from "@/lib/cart-bookings";

export const preferredRegion = "iad1";

/** Download a cart booking invoice PDF. CRON_SECRET or called by backoffice. */
export async function GET(request: NextRequest) {
  const cronAuth = checkCronAuth(request.headers);
  if (!cronAuth.ok) {
    return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  }
  const bookingId = request.nextUrl.searchParams.get("bookingId");
  if (!bookingId) return NextResponse.json({ error: "bookingId is required" }, { status: 400 });
  try {
    const invoice = await getCartBookingInvoicePdf(bookingId);
    if (!invoice) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    return new NextResponse(Buffer.from(invoice.bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${invoice.filename}"`,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
