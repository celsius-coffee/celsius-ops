/**
 * Stripe Connect onboarding for per-outlet Direct Charges.
 *
 * Connected accounts are created with Accounts v2:
 *   dashboard = full
 *   fees_collector = stripe   (connected account pays Stripe fees)
 *   losses_collector = stripe
 * which is the v2 equivalent of Standard / controller.fees.payer=account.
 *
 * Shah Alam is the platform account and is never onboarded as Connect.
 */

export const PLATFORM_STORE_ID = "shah-alam";
export const STRIPE_V2_VERSION = "2026-12-16.endive";

export type ConnectStatus = "platform" | "not_connected" | "onboarding_incomplete" | "connected";

export type OutletConnectProfile = {
  storeId: string;
  displayName: string;
  legalName: string;
  registrationNo: string;
  maybankAccount: string;
};

export const OUTLET_CONNECT_PROFILES: Record<string, OutletConnectProfile> = {
  "shah-alam": {
    storeId: "shah-alam",
    displayName: "Shah Alam",
    legalName: "CELSIUS COFFEE SDN. BHD.",
    registrationNo: "202101024485 (1424785-A)",
    maybankAccount: "5622 6357 4384",
  },
  tamarind: {
    storeId: "tamarind",
    displayName: "Tamarind",
    legalName: "CELSIUS COFFEE TAMARIND SDN. BHD.",
    registrationNo: "202501036872 (1638282-K)",
    maybankAccount: "5622 6365 9345",
  },
  conezion: {
    storeId: "conezion",
    displayName: "Putrajaya",
    legalName: "CELSIUS COFFEE CONEZION SDN. BHD.",
    registrationNo: "202501044958 (1646366-U)",
    maybankAccount: "5622 6366 2644",
  },
};

export function isPlatformStore(storeId: string): boolean {
  return storeId === PLATFORM_STORE_ID;
}

export function canOnboardStore(storeId: string): boolean {
  return storeId === "tamarind" || storeId === "conezion";
}

export function connectStatusForOutlet(opts: {
  storeId: string;
  stripeAccountId: string | null | undefined;
  stripeOnboarded: boolean | null | undefined;
}): ConnectStatus {
  if (isPlatformStore(opts.storeId)) return "platform";
  if (!opts.stripeAccountId) return "not_connected";
  if (opts.stripeOnboarded) return "connected";
  return "onboarding_incomplete";
}

export function connectStatusLabel(status: ConnectStatus): string {
  switch (status) {
    case "platform":
      return "Platform account (HQ)";
    case "not_connected":
      return "Not Connected";
    case "onboarding_incomplete":
      return "Onboarding Incomplete";
    case "connected":
      return "Connected & Payouts Enabled";
  }
}

export function isAccountReadyForDirectCharges(account: {
  charges_enabled?: boolean | null;
  payouts_enabled?: boolean | null;
}): boolean {
  return account.charges_enabled === true && account.payouts_enabled === true;
}

export function backofficeBaseUrl(requestUrl?: string): string {
  const fromEnv = process.env.NEXT_PUBLIC_BACKOFFICE_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  if (requestUrl) {
    try {
      return new URL(requestUrl).origin;
    } catch {
      /* fall through */
    }
  }
  return "https://backoffice.celsiuscoffee.com";
}

function stripeSecret(): string {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set on the backoffice deployment");
  return key;
}

async function stripeFetch(path: string, init: RequestInit & { v2?: boolean } = {}): Promise<unknown> {
  const { v2, headers, ...rest } = init;
  const res = await fetch(`https://api.stripe.com${path}`, {
    ...rest,
    headers: {
      Authorization: `Bearer ${stripeSecret()}`,
      ...(v2
        ? { "Content-Type": "application/json", "Stripe-Version": STRIPE_V2_VERSION }
        : { "Content-Type": "application/x-www-form-urlencoded" }),
      ...(headers ?? {}),
    },
  });
  const data = (await res.json()) as { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data.error?.message ?? `Stripe request failed (${res.status})`);
  }
  return data;
}

function connectedAccountPayload(
  profile: OutletConnectProfile,
  capabilities: Record<string, { requested: true }>,
) {
  return {
    display_name: profile.legalName,
    dashboard: "full",
    identity: {
      country: "my",
      entity_type: "company",
      business_details: {
        registered_name: profile.legalName,
      },
    },
    configuration: {
      merchant: { capabilities },
    },
    defaults: {
      currency: "myr",
      locales: ["en-MY"],
      responsibilities: {
        fees_collector: "stripe",
        losses_collector: "stripe",
      },
    },
    metadata: {
      store_id: profile.storeId,
      maybank_account: profile.maybankAccount,
    },
    include: ["configuration.merchant", "identity", "requirements"],
  };
}

export async function createConnectedAccount(profile: OutletConnectProfile): Promise<string> {
  const fullCapabilities = {
    card_payments: { requested: true as const },
    fpx_payments: { requested: true as const },
    grabpay_payments: { requested: true as const },
  };

  let data: { id?: string };
  try {
    data = (await stripeFetch("/v2/core/accounts", {
      method: "POST",
      v2: true,
      body: JSON.stringify(connectedAccountPayload(profile, fullCapabilities)),
    })) as { id?: string };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!/capability|fpx|grabpay/i.test(message)) throw err;
    data = (await stripeFetch("/v2/core/accounts", {
      method: "POST",
      v2: true,
      body: JSON.stringify(
        connectedAccountPayload(profile, { card_payments: { requested: true } }),
      ),
    })) as { id?: string };
  }

  if (!data.id) throw new Error("Stripe did not return a connected account id");
  return data.id;
}

export async function createAccountOnboardingLink(opts: {
  accountId: string;
  returnUrl: string;
  refreshUrl: string;
}): Promise<string> {
  try {
    const data = (await stripeFetch("/v2/core/account_links", {
      method: "POST",
      v2: true,
      body: JSON.stringify({
        account: opts.accountId,
        use_case: {
          type: "account_onboarding",
          account_onboarding: {
            return_url: opts.returnUrl,
            refresh_url: opts.refreshUrl,
            collection_options: { fields: "eventually_due" },
          },
        },
      }),
    })) as { url?: string };
    if (!data.url) throw new Error("Stripe did not return an onboarding URL");
    return data.url;
  } catch (err) {
    // Fallback to v1 Account Links if Accounts v2 links are unavailable.
    const body = new URLSearchParams({
      account: opts.accountId,
      refresh_url: opts.refreshUrl,
      return_url: opts.returnUrl,
      type: "account_onboarding",
    });
    const data = (await stripeFetch("/v1/account_links", {
      method: "POST",
      body,
    })) as { url?: string };
    if (!data.url) {
      throw err instanceof Error ? err : new Error("Failed to create Stripe onboarding link");
    }
    return data.url;
  }
}

export async function retrieveConnectedAccount(accountId: string): Promise<{
  id: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
}> {
  const data = (await stripeFetch(`/v1/accounts/${encodeURIComponent(accountId)}`, {
    method: "GET",
  })) as { id: string; charges_enabled?: boolean; payouts_enabled?: boolean };
  return {
    id: data.id,
    charges_enabled: data.charges_enabled === true,
    payouts_enabled: data.payouts_enabled === true,
  };
}
