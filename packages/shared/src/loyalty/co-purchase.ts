import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-side co-purchase lookup. `get_co_purchased_products` and the
 * `product_co_purchase_scores` materialized view are service-role only —
 * native apps must not call the RPC with the public anon key.
 *
 * Callers: the shared pairing engine (POS + cart upsell) and the public
 * order-app route the pickup product page uses for Pair With ranking.
 */

export type CoPurchaseScore = {
  paired_with: string;
  co_count: number;
};

type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

const PRODUCT_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

export function parseCoPurchaseQuery(
  productId: unknown,
  limit: unknown,
): { ok: true; productId: string; limit: number } | { ok: false; error: string } {
  if (typeof productId !== "string" || !PRODUCT_ID_RE.test(productId)) {
    return { ok: false, error: "Invalid product_id" };
  }
  const raw = typeof limit === "number" ? limit : Number(limit);
  const parsed = Number.isFinite(raw) ? Math.floor(raw) : DEFAULT_LIMIT;
  const clamped = Math.min(MAX_LIMIT, Math.max(1, parsed || DEFAULT_LIMIT));
  return { ok: true, productId, limit: clamped };
}

export function sanitizeCoPurchaseScores(rows: unknown): CoPurchaseScore[] {
  if (!Array.isArray(rows)) return [];
  const out: CoPurchaseScore[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const paired = (row as { paired_with?: unknown }).paired_with;
    const count = Number((row as { co_count?: unknown }).co_count ?? 0);
    if (typeof paired !== "string" || !PRODUCT_ID_RE.test(paired)) continue;
    if (!Number.isFinite(count) || count < 0) continue;
    out.push({ paired_with: paired, co_count: Math.floor(count) });
  }
  return out;
}

/** Top-N products historically bought with `productId`. Empty on bad input
 *  or RPC failure so callers can fall back to category / other signals. */
export async function fetchCoPurchasedProducts(
  supabase: RpcClient | SupabaseClient,
  productId: string,
  limit = DEFAULT_LIMIT,
): Promise<CoPurchaseScore[]> {
  const parsed = parseCoPurchaseQuery(productId, limit);
  if (!parsed.ok) return [];

  const { data, error } = await supabase.rpc("get_co_purchased_products", {
    for_product_id: parsed.productId,
    limit_count: parsed.limit,
  });
  if (error) {
    console.warn("[co-purchase] rpc failed", error.message ?? error);
    return [];
  }
  return sanitizeCoPurchaseScores(data);
}
