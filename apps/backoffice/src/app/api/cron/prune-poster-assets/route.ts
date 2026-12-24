import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/pickup/supabase";
import { checkCronAuth } from "@celsius/shared";
import {
  listPosterAssets,
  loadReferencedUrls,
  partitionOrphans,
  selectDeletableOrphans,
  referencesLookSafe,
} from "@/lib/pickup/poster-assets";
import { POSTER_BUCKET, POSTER_PREFIX } from "@/lib/image-storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET /api/cron/prune-poster-assets  (Vercel Cron, weekly)
 *
 * Deletes poster images in Supabase Storage that no splash_posters row uses
 * (see lib/pickup/poster-assets for what counts as used).
 *
 * Safety:
 *   - Scoped to posters/uploads/. Product images and older files are untouched.
 *   - GRACE_DAYS window: an upload is stored before the operator saves the row,
 *     so a fresh unreferenced file may be mid-edit, not abandoned.
 */
const GRACE_DAYS = 7;

export async function GET(req: NextRequest) {
  const cronAuth = checkCronAuth(req.headers);
  if (!cronAuth.ok) {
    return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });
  }

  const supabase = getSupabaseAdmin();

  const [assets, refs] = await Promise.all([
    listPosterAssets(supabase),
    loadReferencedUrls(supabase),
  ]);
  // Circuit breaker: never mass-delete when the reference query came back
  // empty while storage has assets — that signals a failed/misconfigured
  // query, not that every poster is genuinely orphaned.
  if (!referencesLookSafe(assets.length, refs.length)) {
    return NextResponse.json(
      { error: "Aborting: poster assets exist but zero references loaded" },
      { status: 500 },
    );
  }

  // Copies made by scripts/migrate-cloudinary-to-supabase.ts look unused until
  // its `switch` step has pointed the rows at them, so delete nothing before then.
  if (refs.some((url) => url.includes("res.cloudinary.com"))) {
    return NextResponse.json({ ok: true, skipped: "posters still link to Cloudinary" });
  }

  const { orphans } = partitionOrphans(assets, refs);
  const deletable = selectDeletableOrphans(orphans, GRACE_DAYS * 86_400_000);

  // Defence in depth: never touch anything outside the posters prefix, even
  // if the listing logic ever changes upstream.
  const targets = deletable.filter((a) => a.path.startsWith(`${POSTER_PREFIX}/`));

  let deleted = 0;
  let reclaimedBytes = 0;
  for (let i = 0; i < targets.length; i += 100) {
    const chunk = targets.slice(i, i + 100);
    const { data, error } = await supabase.storage
      .from(POSTER_BUCKET)
      .remove(chunk.map((a) => a.path));
    if (error) {
      console.error("[cron/prune-poster-assets] remove failed:", error.message);
      return NextResponse.json({ error: error.message, deleted }, { status: 500 });
    }
    const removed = new Set(data.map((f) => f.name));
    for (const a of chunk) {
      if (!removed.has(a.path)) continue;
      deleted += 1;
      reclaimedBytes += a.bytes;
    }
  }

  const summary = {
    scanned: assets.length,
    orphans: orphans.length,
    skippedWithinGrace: orphans.length - deletable.length,
    deleted,
    reclaimedBytes,
    graceDays: GRACE_DAYS,
  };
  if (deleted > 0) {
    console.log("[cron/prune-poster-assets]", JSON.stringify(summary));
  }
  return NextResponse.json({ ok: true, ...summary });
}
