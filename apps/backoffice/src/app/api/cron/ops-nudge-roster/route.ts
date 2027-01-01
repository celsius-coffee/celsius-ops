import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { runRosterPublishNudges } from "@/lib/ops-nudges";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/ops-nudge-roster — record active outlets with no published roster for this week.
 *
 * Records only; sends no messages (owner, 31 Dec 2026). OPS_NUDGES_MODE
 * (off|shadow|armed), default armed.
 */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  try {
    const result = await runRosterPublishNudges();
    console.log(`[cron/ops-nudge-roster] mode=${result.mode} items=${result.items}`);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ops-nudge-roster failed";
    console.error("[cron/ops-nudge-roster]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
