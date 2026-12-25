/**
 * Keeps order.celsiuscoffee.com registered for Apple Pay / Google Pay on every
 * Stripe account that takes web payments.
 *
 * Stripe checks the domain against the account RUNNING the charge. With Direct
 * Charges that is the outlet's connected account, so the HQ registration does
 * not count. When Putrajaya and Tamarind moved to their own accounts (#1311,
 * 21 Dec 2026) nobody registered the domain there: Stripe silently dropped the
 * wallet buttons and showed a bare card form instead, with no error anywhere.
 *
 * Dependency-free so the root vitest run can load it.
 */

/** Stripe-hosted association file. The older /apple-pay/domain-association URL now 404s. */
export const STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL =
  "https://stripe.com/files/apple-pay/apple-developer-merchantid-domain-association";


type WalletStatus = { status: string; status_details?: { error_message?: string } };
export type WalletDomain = {
  id: string;
  enabled: boolean;
  apple_pay: WalletStatus;
  google_pay: WalletStatus;
};
type RequestOptions = { stripeAccount: string } | undefined;

/** The slice of `stripe.paymentMethodDomains` used here. */
export type DomainApi = {
  list(params: { domain_name: string; limit: number }, options?: RequestOptions): PromiseLike<{ data: WalletDomain[] }>;
  create(params: { domain_name: string }, options?: RequestOptions): PromiseLike<WalletDomain>;
  validate(id: string, params: Record<string, never>, options?: RequestOptions): PromiseLike<WalletDomain>;
};

export type WalletDomainResult = { registered: boolean; problem: string | null };

export async function ensureWalletDomain(
  api: DomainApi,
  domainName: string,
  options: RequestOptions,
): Promise<WalletDomainResult> {
  const existing = (await api.list({ domain_name: domainName, limit: 1 }, options)).data[0];
  let domain = existing ?? (await api.create({ domain_name: domainName }, options));

  // Switched off by hand in Stripe: report it, don't override the choice.
  if (!domain.enabled) return { registered: false, problem: "domain is disabled in Stripe" };

  if (domain.apple_pay.status !== "active" || domain.google_pay.status !== "active") {
    domain = await api.validate(domain.id, {}, options);
  }
  const problems = (["apple_pay", "google_pay"] as const)
    .filter((w) => domain[w].status !== "active")
    .map((w) => `${w}: ${domain[w].status_details?.error_message ?? domain[w].status}`);
  return { registered: !existing, problem: problems.length > 0 ? problems.join("; ") : null };
}

export type WalletOrder = { store_id: string; payment_provider_ref: string | null };

/**
 * Outlets where most Apple/Google Pay web orders go unpaid, whatever the cause.
 * Normal days sit at 60-95% paid; the Dec 2026 breakage ran at 0-30%.
 */
export function outletsWithFailingWallets(
  orders: WalletOrder[],
  minOrders = 5,
  minPaidShare = 0.4,
): Array<{ storeId: string; orders: number; paid: number }> {
  const byStore = new Map<string, { orders: number; paid: number }>();
  for (const o of orders) {
    const s = byStore.get(o.store_id) ?? { orders: 0, paid: 0 };
    s.orders += 1;
    if (o.payment_provider_ref) s.paid += 1;
    byStore.set(o.store_id, s);
  }
  return [...byStore]
    .filter(([, s]) => s.orders >= minOrders && s.paid / s.orders < minPaidShare)
    .map(([storeId, s]) => ({ storeId, ...s }));
}
