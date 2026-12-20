import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { isPlatformStore } from "@/lib/stripe-connect";
import { syncOutletOnboardingStatus } from "@/lib/stripe-connect-onboard";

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
  if (isPlatformStore(storeId)) {
    return NextResponse.json({
      storeId,
      stripeAccountId: null,
      stripeOnboarded: false,
      platform: true,
    });
  }

  try {
    const result = await syncOutletOnboardingStatus(storeId);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to refresh Stripe status";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
