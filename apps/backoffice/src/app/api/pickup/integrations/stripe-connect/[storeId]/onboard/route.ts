import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { startOutletOnboarding } from "@/lib/stripe-connect-onboard";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ storeId: string }> },
) {
  try {
    await requireRole(req.headers, "ADMIN");
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { storeId } = await params;
  try {
    const result = await startOutletOnboarding(storeId, req.url);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to start Stripe onboarding";
    const status = /Only Tamarind|Unknown outlet|Outlet not found/.test(message) ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
