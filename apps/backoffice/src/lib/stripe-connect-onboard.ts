import { getSupabaseAdmin } from "@/lib/pickup/supabase";
import {
  OUTLET_CONNECT_PROFILES,
  backofficeBaseUrl,
  canOnboardStore,
  createAccountOnboardingLink,
  createConnectedAccount,
  isAccountReadyForDirectCharges,
  retrieveConnectedAccount,
} from "@/lib/stripe-connect";

type OutletConnectRow = {
  pickupStoreId: string | null;
  stripeAccountId: string | null;
  stripeOnboarded: boolean | null;
  companyName: string | null;
};

async function loadOutlet(storeId: string): Promise<OutletConnectRow> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("Outlet")
    .select("pickupStoreId, stripeAccountId, stripeOnboarded, companyName")
    .eq("pickupStoreId", storeId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Outlet not found");
  return data as OutletConnectRow;
}

async function saveAccountId(storeId: string, accountId: string) {
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("Outlet")
    .update({
      stripeAccountId: accountId,
      updatedAt: new Date().toISOString(),
    })
    .eq("pickupStoreId", storeId);
  if (error) throw new Error(error.message);
}

export async function syncOutletOnboardingStatus(storeId: string): Promise<{
  storeId: string;
  stripeAccountId: string | null;
  stripeOnboarded: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
}> {
  const outlet = await loadOutlet(storeId);
  if (!outlet.stripeAccountId) {
    return {
      storeId,
      stripeAccountId: null,
      stripeOnboarded: false,
      chargesEnabled: false,
      payoutsEnabled: false,
    };
  }

  const account = await retrieveConnectedAccount(outlet.stripeAccountId);
  const ready = isAccountReadyForDirectCharges(account);
  const supabase = getSupabaseAdmin();
  const { error } = await supabase
    .from("Outlet")
    .update({
      stripeOnboarded: ready,
      updatedAt: new Date().toISOString(),
    })
    .eq("pickupStoreId", storeId);
  if (error) throw new Error(error.message);

  return {
    storeId,
    stripeAccountId: outlet.stripeAccountId,
    stripeOnboarded: ready,
    chargesEnabled: account.charges_enabled,
    payoutsEnabled: account.payouts_enabled,
  };
}

export async function startOutletOnboarding(storeId: string, requestUrl: string): Promise<{
  url: string;
  stripeAccountId: string;
}> {
  if (!canOnboardStore(storeId)) {
    throw new Error("Only Tamarind and Conezion onboard as Stripe connected accounts");
  }
  const profile = OUTLET_CONNECT_PROFILES[storeId];
  if (!profile) throw new Error("Unknown outlet");

  const outlet = await loadOutlet(storeId);
  let accountId = outlet.stripeAccountId;
  if (!accountId) {
    accountId = await createConnectedAccount({
      ...profile,
      legalName: outlet.companyName || profile.legalName,
    });
    await saveAccountId(storeId, accountId);
  }

  const base = backofficeBaseUrl(requestUrl);
  const url = await createAccountOnboardingLink({
    accountId,
    returnUrl: `${base}/api/pickup/integrations/stripe-connect/${storeId}/return`,
    refreshUrl: `${base}/api/pickup/integrations/stripe-connect/${storeId}/refresh`,
  });

  return { url, stripeAccountId: accountId };
}
