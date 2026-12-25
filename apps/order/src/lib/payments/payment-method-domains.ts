import { stripeAccountHeaders } from "./stripe-connect";

/**
 * Apple Pay / Google Pay on the web only appear when the checkout domain is
 * registered on the Stripe account that creates the PaymentIntent.
 *
 * Shah Alam charges the platform account, where order.celsiuscoffee.com is
 * already registered. Conezion and Tamarind use Direct Charges, and Stripe
 * requires the same domain on each connected account. Without that, Elements
 * silently falls back to the card form — which is what iPhone Safari showed
 * at Putrajaya.
 */

export const DEFAULT_WEB_PAYMENT_DOMAIN = "order.celsiuscoffee.com";

/** Stripe-hosted association file. The previous /apple-pay/domain-association URL now 404s. */
export const STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL =
  "https://stripe.com/files/apple-pay/apple-developer-merchantid-domain-association";

export function webPaymentDomain(): string {
  const base = process.env.NEXT_PUBLIC_BASE_URL?.trim();
  if (base) {
    try {
      return new URL(base).hostname;
    } catch {
      /* fall through */
    }
  }
  return DEFAULT_WEB_PAYMENT_DOMAIN;
}

type DomainList = {
  data?: Array<{ id?: string; domain_name?: string; enabled?: boolean }>;
};

export async function ensurePaymentMethodDomain(opts: {
  secretKey: string;
  stripeAccountId?: string | null;
  domain?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; created: boolean; error?: string }> {
  const domain = (opts.domain ?? webPaymentDomain()).trim();
  const fetchImpl = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${opts.secretKey}`,
    ...stripeAccountHeaders(opts.stripeAccountId),
  };

  try {
    const listRes = await fetchImpl(
      `https://api.stripe.com/v1/payment_method_domains?domain_name=${encodeURIComponent(domain)}&limit=10`,
      { headers },
    );
    const listJson = (await listRes.json()) as DomainList & { error?: { message?: string } };
    if (!listRes.ok) {
      return { ok: false, created: false, error: listJson.error?.message ?? `list failed (${listRes.status})` };
    }
    const existing = (listJson.data ?? []).find((d) => d.domain_name === domain);
    if (existing?.enabled !== false && existing) {
      return { ok: true, created: false };
    }

    const body = new URLSearchParams({ domain_name: domain });
    const createRes = await fetchImpl("https://api.stripe.com/v1/payment_method_domains", {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
    const createJson = (await createRes.json()) as { error?: { message?: string } };
    if (!createRes.ok) {
      return { ok: false, created: false, error: createJson.error?.message ?? `create failed (${createRes.status})` };
    }
    return { ok: true, created: true };
  } catch (err) {
    return { ok: false, created: false, error: err instanceof Error ? err.message : String(err) };
  }
}
