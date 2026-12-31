import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { runReviewNudges } from "@/lib/ops-nudges";
import { syncNegativeReviewDrafts } from "@/lib/reviews/sync-negatives";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/ops-nudge-review — pulls new negative Google reviews into
 * ReviewReplyDraft (so the reviews board has them without anyone opening it),
 * then records new bad reviews: internal QR <=2* and Google <=3*, last 72h.
 *
 * Records only; sends no messages (owner, 31 Dec 2026). OPS_NUDGES_MODE
 * (off|shadow|armed), default armed.
 */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  try {
    // 1) Ingest new negative Google reviews into ReviewReplyDraft (same path the
    // board uses) so they don't depend on a human opening the reviews board. Best-effort.
    let ingest = { created: 0, resolved: 0 };
    try {
      ingest = await syncNegativeReviewDrafts();
    } catch (e) {
      console.error("[cron/ops-nudge-review] negative-review sync failed:", e);
    }
    // 2) Record the new negatives.
    const result = await runReviewNudges();
    console.log(
      `[cron/ops-nudge-review] ingested=${ingest.created} resolved=${ingest.resolved} mode=${result.mode} items=${result.items}`,
    );
    return NextResponse.json({ ok: true, ingest, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ops-nudge-review failed";
    console.error("[cron/ops-nudge-review]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
