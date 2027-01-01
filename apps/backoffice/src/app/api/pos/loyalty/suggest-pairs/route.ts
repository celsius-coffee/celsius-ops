import { NextRequest, NextResponse } from "next/server";
import { requirePosApiAuth } from "@/lib/pos-auth";
import { createClient } from "@supabase/supabase-js";
import { suggestPairs } from "@celsius/shared";

/**
 * POST /api/pos/loyalty/suggest-pairs
 * Body: { outlet_id?, cart_product_ids: string[], usual_product_ids?: string[] }
 *
 * The in-store "Pair with a Bite" surface (POS customer display + register).
 * Thin wrapper over the SHARED pairing engine (@celsius/shared suggestPairs) —
 * the same engine powers the customer app's in-cart upsell (channel:"pickup"),
 * so the two never drift and the nightly weight tuner moves both at once.
 */
function getPosPairingClient() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_LOYALTY_SUPABASE_URL ||
    "";
  // Co-purchase RPC is service-role only. Falling back to the anon key
  // would 401 the till "Pair with a Bite" co-purchase signal.
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.LOYALTY_SUPABASE_SERVICE_ROLE_KEY ||
    "";
  if (!url || !key) {
    throw new Error("POS pairing requires the Supabase service role");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function POST(req: NextRequest) {
  const { block } = await requirePosApiAuth(req, "pos/loyalty/suggest-pairs");
  if (block) return block;

  try {
    const body = await req.json();
    const supabase = getPosPairingClient();

    // The POS apps (register + customer display) send the LOYALTY outlet id,
    // but the shared engine's "86" overlay reads outlet_product_availability,
    // which is keyed by STORE SLUG (e.g. "shah-alam"). Resolve loyalty id →
    // store slug here so snoozed items are actually dropped from suggestions —
    // otherwise an item hidden from the menu still surfaces in "Pair with a
    // Bite" and the customer can order it. Falls back to the raw id if the
    // outlet can't be resolved (preserves combo outlet-targeting, which stores
    // both keys). The slug also matches combo outlet_ids, same as the web path.
    const loyaltyOutletId: string | null = body?.outlet_id ?? null;
    let outletId = loyaltyOutletId;
    if (loyaltyOutletId) {
      const { data: os } = await supabase
        .from("outlet_settings")
        .select("store_id")
        .eq("loyalty_outlet_id", loyaltyOutletId)
        .maybeSingle();
      const storeId = (os as { store_id?: string } | null)?.store_id;
      if (storeId) outletId = storeId;
    }

    const { pairs, round } = await suggestPairs({
      supabase,
      cartProductIds: Array.isArray(body?.cart_product_ids) ? body.cart_product_ids : [],
      usualProductIds: Array.isArray(body?.usual_product_ids) ? body.usual_product_ids : [],
      outletId,
      channel: "pos",
    });
    return NextResponse.json({ pairs, round });
  } catch (err) {
    console.error("[pos/loyalty/suggest-pairs] error:", err);
    return NextResponse.json({ pairs: [], round: null });
  }
}
