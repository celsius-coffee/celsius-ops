/**
 * Web QR checkout helpers. Kept free of React so the method-switch rules
 * can be unit-tested without mounting the checkout page.
 *
 * Live routing (payment_gateway_config): Apple Pay / Google Pay settle on
 * Stripe; card, FPX, and Malaysian e-wallets settle on a hosted gateway
 * (Revenue Monster or iPay88). The checkout page must start a fresh payment
 * whenever the customer changes method — otherwise the first Stripe
 * PaymentIntent stays mounted and every later method still shows the card
 * form.
 */

export const STRIPE_WALLET_METHODS = new Set(["apple_pay", "google_pay"]);

export type GatewayMethodLike = {
  method_id: string;
  enabled?: boolean;
  provider?: string | null;
};

export function isStripeWalletMethod(method: string | null | undefined): boolean {
  return !!method && STRIPE_WALLET_METHODS.has(method);
}

/** Hosted-gateway methods redirect; they must never keep a Stripe card sheet. */
export function isHostedCheckoutMethod(method: string | null | undefined): boolean {
  return !!method && !isStripeWalletMethod(method);
}

export function providerForCheckoutMethod(
  method: string,
  methods: GatewayMethodLike[] | null | undefined,
): "stripe" | "revenue_monster" {
  const row = methods?.find((m) => m.method_id === method);
  if (row?.provider === "stripe" || row?.provider === "revenue_monster") {
    return row.provider;
  }
  // Fallbacks match DEFAULT_GATEWAY_METHODS when config has not loaded yet.
  return isStripeWalletMethod(method) ? "stripe" : "revenue_monster";
}

/**
 * After an order exists, changing method must tear down any Stripe sheet
 * and start the newly selected method. Selecting the same method is a no-op.
 */
export function shouldRestartPaymentOnMethodChange(
  previousMethod: string,
  nextMethod: string,
  orderId: string | null | undefined,
): boolean {
  return !!orderId && previousMethod !== nextMethod;
}
