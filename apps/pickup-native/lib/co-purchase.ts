const API_BASE = "https://order.celsiuscoffee.com";

/**
 * "What do customers actually buy together?" — backed by the
 * product_co_purchase_scores materialized view, fed by 12 months of
 * StoreHub POS baskets (~5.7k multi-item baskets, 96% name-matched
 * to the products catalog). Refreshed nightly.
 *
 * This is the data signal that ranks the Pair With section once the
 * combo-eligible items have taken the top slots. Combo first because
 * it's a real money-saving deal; co-purchase next because it's the
 * historically-validated next-best suggestion; category fallback
 * last for products that have no co-purchase history yet.
 *
 * The RPC is service-role only, so this reads through the order app
 * instead of calling Supabase with the public anon key.
 */

export type CoPurchaseScore = {
  paired_with: string;  // product id
  co_count: number;     // # baskets the pair co-occurred in
};

/** Top-N products historically bought together with the given product.
 *  Returns empty array on API failure or for products with no signal —
 *  caller should fall back to category-based selection in that case. */
export async function fetchCoPurchasedProducts(
  productId: string,
  limit = 20,
): Promise<CoPurchaseScore[]> {
  if (!productId) return [];
  try {
    const params = new URLSearchParams({
      product_id: productId,
      limit: String(limit),
    });
    const res = await fetch(`${API_BASE}/api/co-purchased-products?${params}`);
    if (!res.ok) {
      console.warn("[co-purchase] api failed", res.status);
      return [];
    }
    const json = (await res.json()) as { scores?: CoPurchaseScore[] };
    return Array.isArray(json.scores) ? json.scores : [];
  } catch (err) {
    console.warn("[co-purchase] api failed", err);
    return [];
  }
}
