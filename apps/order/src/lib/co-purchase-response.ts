import {
  fetchCoPurchasedProducts,
  parseCoPurchaseQuery,
  type CoPurchaseScore,
} from "@celsius/shared";

type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

/** Shared by the route handler and unit tests so the public payload stays
 *  limited to co-purchase scores. */
export async function loadCoPurchasedProductScores(
  supabase: RpcClient,
  productId: unknown,
  limit: unknown,
): Promise<
  | { status: 400; body: { error: string; scores: CoPurchaseScore[] } }
  | { status: 200; body: { scores: CoPurchaseScore[] } }
> {
  const parsed = parseCoPurchaseQuery(productId, limit);
  if (!parsed.ok) {
    return { status: 400, body: { error: parsed.error, scores: [] } };
  }
  const scores = await fetchCoPurchasedProducts(supabase, parsed.productId, parsed.limit);
  return { status: 200, body: { scores } };
}
