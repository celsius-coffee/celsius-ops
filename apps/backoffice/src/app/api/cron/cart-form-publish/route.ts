import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { publishCartForm } from "@/lib/cart-closing/form-publish";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Publishes a merged change to the coffee-cart WhatsApp form, once per version. */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });

  try {
    const result = await publishCartForm();
    const line = `[cron/cart-form-publish] ${result.outcome} ${result.detail ?? ""}`;
    if (/^(rejected|blocked)/.test(result.outcome)) console.error(line);
    else if (result.outcome !== "done_before") console.log(line);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[cron/cart-form-publish]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
