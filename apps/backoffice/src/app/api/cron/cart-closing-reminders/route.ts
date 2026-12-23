import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { runCartClosingReminders } from "@/lib/cart-closing/reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Same-day coffee-cart quote and deposit reminders.
 * Free-form WhatsApp only; skips threads whose 24-hour window has closed.
 */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });

  try {
    const result = await runCartClosingReminders(new Date());
    console.log(
      `[cron/cart-closing-reminders] considered=${result.considered} quote=${result.quoteReminders} deposit=${result.depositReminders}`,
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[cron/cart-closing-reminders]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
