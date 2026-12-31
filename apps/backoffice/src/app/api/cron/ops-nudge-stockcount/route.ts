import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { runStockCountNudges } from "@/lib/ops-nudges";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/ops-nudge-stockcount — record outlets with no stock count on a scheduled count day
 * (Settings → Stock Count).
 *
 * Records only; sends no messages (owner, 31 Dec 2026). OPS_NUDGES_MODE
 * (off|shadow|armed), default armed.
 */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  try {
    const result = await runStockCountNudges();
    console.log(`[cron/ops-nudge-stockcount] mode=${result.mode} items=${result.items}`);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ops-nudge-stockcount failed";
    console.error("[cron/ops-nudge-stockcount]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
