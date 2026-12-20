import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/pickup/supabase";
import { requireRole } from "@/lib/auth";
import {
  OUTLET_CONNECT_PROFILES,
  connectStatusForOutlet,
  connectStatusLabel,
} from "@/lib/stripe-connect";

export async function GET(req: NextRequest) {
  try {
    await requireRole(req.headers, "ADMIN");
  } catch {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("Outlet")
    .select("pickupStoreId, companyName, regNo, stripeAccountId, stripeOnboarded, stripeEnabled")
    .not("pickupStoreId", "is", null)
    .order("pickupStoreId");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const outlets = (data ?? []).map((row) => {
    const storeId = row.pickupStoreId as string;
    const profile = OUTLET_CONNECT_PROFILES[storeId];
    const status = connectStatusForOutlet({
      storeId,
      stripeAccountId: row.stripeAccountId,
      stripeOnboarded: row.stripeOnboarded,
    });
    return {
      store_id: storeId,
      display_name: profile?.displayName ?? storeId,
      legal_name: row.companyName || profile?.legalName || null,
      registration_no: row.regNo || profile?.registrationNo || null,
      maybank_account: profile?.maybankAccount ?? null,
      stripe_account_id: row.stripeAccountId,
      stripe_onboarded: !!row.stripeOnboarded,
      stripe_enabled: !!row.stripeEnabled,
      status,
      status_label: connectStatusLabel(status),
    };
  });

  return NextResponse.json({ outlets });
}
