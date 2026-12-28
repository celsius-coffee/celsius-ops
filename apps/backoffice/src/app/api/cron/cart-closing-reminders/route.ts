import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { publishCartForm } from "@/lib/cart-closing/form-publish";
import { runCartClosingReminders } from "@/lib/cart-closing/reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Coffee-cart quote and deposit reminders. Free-form WhatsApp only; skips
 * threads whose 24-hour window has closed. Also publishes a merged change to the
 * booking form, once per version: it shares this cron because the cron budget is full.
 */
async function publishForm(): Promise<string> {
  try {
    const { outcome, detail } = await publishCartForm();
    const line = `[cron/cart-form-publish] ${outcome} ${detail ?? ""}`;
    if (/^(rejected|blocked)/.test(outcome)) console.error(line);
    else if (outcome !== "done_before") console.log(line);
    return outcome;
  } catch (err) {
    console.error("[cron/cart-form-publish]", err instanceof Error ? err.message : String(err));
    return "error";
  }
}

export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });

  try {
    const result = await runCartClosingReminders(new Date());
    console.log(
      `[cron/cart-closing-reminders] considered=${result.considered} quote=${result.quoteReminders} deposit=${result.depositReminders}`,
    );
    return NextResponse.json({ ok: true, ...result, form: await publishForm() });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[cron/cart-closing-reminders]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
