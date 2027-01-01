import { NextRequest, NextResponse } from "next/server";
import { checkCronAuth } from "@celsius/shared";
import { runChecklistNudges } from "@/lib/ops-nudges";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/ops-nudge-checklist — give each overdue checklist an owner (matching area, clocked in,
 * lightest load) and record it. Design: docs/design/checklist-individual-accountability.md.
 *
 * Records only; sends no messages (owner, 31 Dec 2026). OPS_NUDGES_MODE
 * (off|shadow|armed), default armed.
 */
export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  try {
    const result = await runChecklistNudges();
    console.log(
      `[cron/ops-nudge-checklist] mode=${result.mode} items=${result.items}`,
    );
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "ops-nudge-checklist failed";
    console.error("[cron/ops-nudge-checklist]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
