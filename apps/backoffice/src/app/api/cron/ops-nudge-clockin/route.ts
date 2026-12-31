import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { runClockInNudges } from "@/lib/ops-nudges";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/ops-nudge-clockin — record staff with a published shift today who have not clocked in
 * 15 minutes after its start. Once per person per day.
 *
 * Records only; sends no messages (owner, 31 Dec 2026). OPS_NUDGES_MODE
 * (off|shadow|armed), default armed.
 */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  try {
    const result = await runClockInNudges();
    console.log(`[cron/ops-nudge-clockin] mode=${result.mode} items=${result.items}`);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ops-nudge-clockin failed";
    console.error("[cron/ops-nudge-clockin]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
