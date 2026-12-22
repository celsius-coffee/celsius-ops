/**
 * Which gateway(s) can hold the money for an order.
 *
 * `payment_method` is what the customer picked, NOT where they paid: an order
 * placed with Apple Pay and then switched to FPX on the order screen carries a
 * hosted checkout while its method may still say "apple_pay". Every settle path
 * used to route on the method alone, so those paid orders were skipped by the
 * webhook, the poll and the 1-minute cron, and only came out when the 15-minute
 * expire-orders sweep reached them (C-6736, C-7242, C-4937).
 *
 * Rule: a stored checkout id always means "ask the hosted gateway".
 *
 * Dependency-free so the root vitest run can load it.
 */

/** Methods paid on a hosted checkout page (Revenue Monster or iPay88). */
export const HOSTED_METHODS: ReadonlySet<string> = new Set([
  "fpx",
  "tng",
  "boost",
  "shopeepay",
  "grabpay",
  "duitnow",
  "card",
]);

type PaymentHandle = {
  payment_checkout_id: string | null;
  payment_method: string | null;
};

export function isHostedMethod(method: string | null | undefined): boolean {
  return !!method && HOSTED_METHODS.has(method);
}

/** The hosted gateway must be asked before deciding anything about this order. */
export function shouldAskHostedGateway(order: PaymentHandle): boolean {
  return !!order.payment_checkout_id || isHostedMethod(order.payment_method);
}

/**
 * The order has a hosted checkout, but the customer's latest choice is a Stripe
 * wallet. A dead hosted checkout then says nothing about the live attempt: it
 * must not fail the order, and Stripe has to be asked as well.
 */
export function mayAlsoBePaidOnStripe(order: PaymentHandle): boolean {
  return !!order.payment_checkout_id && !!order.payment_method && !isHostedMethod(order.payment_method);
}
