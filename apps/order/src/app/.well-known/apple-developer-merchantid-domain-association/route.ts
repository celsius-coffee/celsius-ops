import { STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL } from "@/lib/payments/wallet-domains";

/**
 * GET /.well-known/apple-developer-merchantid-domain-association
 *
 * Required for Apple Pay domain verification when using Stripe.js.
 * Proxies Stripe's domain association file so Apple can verify
 * that order.celsiuscoffee.com is authorised to use Apple Pay.
 *
 * The domain itself is registered on every Stripe account in use by
 * /api/cron/stripe-wallet-domains.
 */
export async function GET() {
  const res = await fetch(
    STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL,
    { next: { revalidate: 86400 } }   // re-fetch once a day
  );

  if (!res.ok) {
    return new Response("Not found", { status: 404 });
  }

  const text = await res.text();
  return new Response(text, {
    headers: {
      "Content-Type":  "text/plain",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
