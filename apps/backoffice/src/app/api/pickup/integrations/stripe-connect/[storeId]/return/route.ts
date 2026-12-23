import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { backofficeBaseUrl } from "@/lib/stripe-connect";
import { syncOutletOnboardingStatus } from "@/lib/stripe-connect-onboard";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ storeId: string }> },
) {
  const { storeId } = await params;
  const base = backofficeBaseUrl(req.url);
  const dest = new URL("/settings/integrations", base);

  try {
    await requireRole(req.headers, "ADMIN");
  } catch {
    dest.searchParams.set("stripe_connect", "auth");
    dest.searchParams.set("store", storeId);
    return NextResponse.redirect(dest);
  }

  try {
    const result = await syncOutletOnboardingStatus(storeId);
    dest.searchParams.set("stripe_connect", result.stripeOnboarded ? "connected" : "incomplete");
    dest.searchParams.set("store", storeId);
  } catch {
    dest.searchParams.set("stripe_connect", "error");
    dest.searchParams.set("store", storeId);
  }
  return NextResponse.redirect(dest);
}
