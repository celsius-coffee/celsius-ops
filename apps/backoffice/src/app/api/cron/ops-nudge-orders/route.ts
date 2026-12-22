import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { runOrderDeliveryNudges } from "@/lib/ops-nudges";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/ops-nudge-orders — paid app/QR orders the outlet hasn't seen.
 * Dispatched every 5 min by /api/cron/ops-nudges (Vercel's 40-cron cap).
 */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  try {
    const result = await runOrderDeliveryNudges();
    if (result.items > 0) {
      console.log(`[cron/ops-nudge-orders] mode=${result.mode} items=${result.items} staff=${result.staffSent} mgr=${result.managerSent}`);
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ops-nudge-orders failed";
    console.error("[cron/ops-nudge-orders]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
