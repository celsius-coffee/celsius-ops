export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { runCartBookingBalanceReminders } from "@/lib/cart-bookings";

/**
 * Daily: remind deposit-paid coffee-cart bookings whose event is 7 days away
 * in Asia/Kuala_Lumpur and whose remaining balance is still unpaid.
 */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });

  try {
    const result = await runCartBookingBalanceReminders(new Date());
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[cron/cart-booking-balance-reminders]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
