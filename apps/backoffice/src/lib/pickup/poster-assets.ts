/**
 * Orphan detection for poster images in Supabase Storage, used by the prune
 * cron (api/cron/prune-poster-assets).
 *
 * Every upload, Re-crop and AI-compose save stores a new posters/uploads/{uuid}
 * file, and deleting a poster drops only its row. A row can reference a file in
 * THREE places: image_url, original_bg_url (clean pre-flatten background, the
 * anchor for AI re-compose) and composer_state.bgUrl. `duplicate()` copies all
 * three, so a file is an orphan only when NO row references it.
 *
 * If you add another image field to splash_posters, add it to
 * loadReferencedUrls or the sweep will delete images that are in use.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { POSTER_BUCKET, POSTER_PREFIX } from "@/lib/image-storage";

export type PosterAsset = {
  /** Object path inside the posters bucket. */
  path: string;
  bytes: number;
  createdAt: string | null;
};

const PAGE = 1000;

// Only the uploads/ folder is listed: older files elsewhere in the bucket were
// not put there by this flow, so the sweep must not touch them.
export async function listPosterAssets(sb: SupabaseClient): Promise<PosterAsset[]> {
  const assets: PosterAsset[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await sb.storage
      .from(POSTER_BUCKET)
      .list(POSTER_PREFIX, { limit: PAGE, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw new Error(`Poster listing failed: ${error.message}`);
    for (const f of data) {
      if (!f.id) continue; // sub-folder
      assets.push({
        path: `${POSTER_PREFIX}/${f.name}`,
        bytes: Number(f.metadata?.size ?? 0),
        createdAt: f.created_at ?? null,
      });
    }
    if (data.length < PAGE) return assets;
  }
}

// Every image URL referenced by a poster row (see file header).
export async function loadReferencedUrls(sb: SupabaseClient): Promise<string[]> {
  const { data, error } = await sb
    .from("splash_posters")
    .select("image_url, original_bg_url, composer_state");
  if (error) throw new Error(`Supabase fetch error: ${error.message}`);

  const refs: string[] = [];
  for (const row of (data ?? []) as Array<Record<string, unknown>>) {
    if (typeof row.image_url === "string") refs.push(row.image_url);
    if (typeof row.original_bg_url === "string") refs.push(row.original_bg_url);
    const cs = row.composer_state;
    if (cs && typeof cs === "object" && typeof (cs as { bgUrl?: unknown }).bgUrl === "string") {
      refs.push((cs as { bgUrl: string }).bgUrl);
    }
  }
  return refs;
}

// Split assets into referenced vs orphaned. An asset counts as referenced
// when its path appears anywhere in any referenced URL, which tolerates
// cache-bust query strings.
export function partitionOrphans(
  assets: PosterAsset[],
  referencedUrls: string[],
): { referenced: PosterAsset[]; orphans: PosterAsset[] } {
  const haystack = referencedUrls.join("\n");
  const referenced: PosterAsset[] = [];
  const orphans: PosterAsset[] = [];
  for (const a of assets) {
    if (a.path && haystack.includes(a.path)) referenced.push(a);
    else orphans.push(a);
  }
  return { referenced, orphans };
}

// Orphans younger than the grace window are NOT eligible for automated
// deletion. The poster upload flow stores an image BEFORE the
// operator clicks Save, so a brand-new asset is briefly unreferenced while
// it's mid-edit — deleting it would destroy an image about to be saved.
// Assets with an unknown/unparseable age are never auto-deleted (conservative).
export function selectDeletableOrphans(
  orphans: PosterAsset[],
  graceMs: number,
  now: number = Date.now(),
): PosterAsset[] {
  return orphans.filter((a) => {
    if (!a.createdAt) return false;
    const created = Date.parse(a.createdAt);
    if (Number.isNaN(created)) return false;
    return now - created >= graceMs;
  });
}

// Circuit breaker against catastrophic mass-deletion. If storage holds
// poster assets but the Supabase reference query came back EMPTY, the query
// almost certainly failed or is misconfigured (wrong project, renamed
// table, outage) rather than every poster genuinely being orphaned. In that
// case every asset would look like an orphan — refuse to proceed instead.
export function referencesLookSafe(assetCount: number, referenceCount: number): boolean {
  return !(assetCount > 0 && referenceCount === 0);
}
