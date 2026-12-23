/**
 * Per-outlet Stripe Connect routing for Direct Charges.
 *
 * Shah Alam (HQ) is the platform Stripe account. Tamarind and Conezion
 * settle on their own connected accounts once stripe_onboarded is true
 * and stripe_account_id is set. Every other case falls back to the
 * platform account so live orders keep working.
 */

export const PLATFORM_STORE_ID = "shah-alam";

export type OutletStripeRow = {
  store_id?: string | null;
  stripe_account_id?: string | null;
  stripe_onboarded?: boolean | null;
};

export function connectedAccountForDirectCharge(
  storeId: string | null | undefined,
  row: OutletStripeRow | null | undefined,
): string | null {
  const id = (storeId ?? row?.store_id ?? "").trim();
  if (!id || id === PLATFORM_STORE_ID) return null;
  if (!row?.stripe_onboarded) return null;
  const accountId = row.stripe_account_id?.trim() ?? "";
  return accountId || null;
}

export function stripeAccountRequestOptions(
  stripeAccountId: string | null | undefined,
): { stripeAccount: string } | undefined {
  const id = stripeAccountId?.trim();
  return id ? { stripeAccount: id } : undefined;
}

export function stripeAccountHeaders(
  stripeAccountId: string | null | undefined,
): Record<string, string> {
  const id = stripeAccountId?.trim();
  return id ? { "Stripe-Account": id } : {};
}

export async function lookupConnectedAccountId(
  supabase: object,
  storeId: string | null | undefined,
): Promise<string | null> {
  const id = storeId?.trim();
  if (!id || id === PLATFORM_STORE_ID) return null;

  const client = supabase as {
    from: (table: string) => {
      select: (columns: string) => {
        eq: (column: string, value: string) => {
          maybeSingle: () => Promise<{ data: OutletStripeRow | null }>;
        };
      };
    };
  };

  const { data } = await client
    .from("outlet_settings")
    .select("store_id, stripe_account_id, stripe_onboarded")
    .eq("store_id", id)
    .maybeSingle();

  return connectedAccountForDirectCharge(id, data);
}

export function webhookSigningSecrets(): string[] {
  const platform = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
  const connect = process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim() ?? "";
  const secrets: string[] = [];
  if (platform) secrets.push(platform);
  if (connect && connect !== platform) secrets.push(connect);
  return secrets;
}

export function isAccountReadyForDirectCharges(account: {
  charges_enabled?: boolean | null;
  payouts_enabled?: boolean | null;
}): boolean {
  return account.charges_enabled === true && account.payouts_enabled === true;
}
