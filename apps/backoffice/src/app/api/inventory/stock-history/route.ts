import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { loadStockHistory } from "@/lib/inventory/stock-history";

export async function GET(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const params = req.nextUrl.searchParams;
  const outletId = params.get("outletId");
  if (!outletId) return NextResponse.json({ error: "Choose an outlet" }, { status: 400 });
  const days = Math.min(Math.max(Number(params.get("days")) || 7, 1), 90);

  return NextResponse.json(await loadStockHistory({ outletId, productId: params.get("productId") || null, days }));
}
