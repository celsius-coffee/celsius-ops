import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/auth";
import { backofficeBaseUrl } from "@/lib/stripe-connect";
import { startOutletOnboarding } from "@/lib/stripe-connect-onboard";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ storeId: string }> },
) {
  const { storeId } = await params;
  const base = backofficeBaseUrl(req.url);

  try {
    await requireRole(req.headers, "ADMIN");
  } catch {
    return NextResponse.redirect(new URL("/login", base));
  }

  try {
    const { url } = await startOutletOnboarding(storeId, req.url);
    return NextResponse.redirect(url);
  } catch {
    const dest = new URL("/settings/integrations", base);
    dest.searchParams.set("stripe_connect", "error");
    dest.searchParams.set("store", storeId);
    return NextResponse.redirect(dest);
  }
}
