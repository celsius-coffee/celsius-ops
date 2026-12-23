import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { loadCoPurchasedProductScores } from "@/lib/co-purchase-response";

// GET /api/co-purchased-products?product_id=&limit=
//
// Public Pair With ranking for the pickup app. Returns only
// { paired_with, co_count } — the same shape the old anon RPC returned.
// The RPC and materialized view are service-role only, so this route
// uses the admin client. No login: product-page browsing is anonymous.
// GET is CSRF-safe, so native fetch does not need Origin headers.
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const result = await loadCoPurchasedProductScores(
      getSupabaseAdmin(),
      req.nextUrl.searchParams.get("product_id"),
      req.nextUrl.searchParams.get("limit") ?? 20,
    );
    const res = NextResponse.json(result.body, { status: result.status });
    if (result.status === 200) {
      // Nightly refresh — a short CDN cache keeps product-page scrolling cheap.
      res.headers.set("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
    }
    return res;
  } catch (err) {
    console.error("[co-purchased-products] error:", err);
    return NextResponse.json({ scores: [] });
  }
}
