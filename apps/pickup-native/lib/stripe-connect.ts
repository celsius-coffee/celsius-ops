import { initStripe } from "@/lib/stripe-shim";

const PUBLISHABLE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
const MERCHANT_ID =
  process.env.EXPO_PUBLIC_STRIPE_MERCHANT_IDENTIFIER ??
  "merchant.com.celsiuscoffee.pickup";

/** Point Stripe SDK at the outlet connected account, or back at the platform. */
export async function ensureStripeAccount(stripeAccountId?: string | null) {
  await initStripe({
    publishableKey: PUBLISHABLE_KEY,
    merchantIdentifier: MERCHANT_ID,
    urlScheme: "celsiuscoffee",
    stripeAccountId: stripeAccountId || undefined,
  });
}
