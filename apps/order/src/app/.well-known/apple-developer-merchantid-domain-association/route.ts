import { STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL } from "@/lib/payments/payment-method-domains";

/**
 * GET /.well-known/apple-developer-merchantid-domain-association
 *
 * Required for Apple Pay domain verification when using Stripe.js.
 * Proxies Stripe's domain association file so Apple can verify
 * that order.celsiuscoffee.com is authorised to use Apple Pay.
 *
 * After deploying, register the domain in Stripe Dashboard:
 * Settings → Wallets → Apple Pay → Add domain → order.celsiuscoffee.com
 *
 * Direct Charge connected accounts (Conezion, Tamarind) also need the
 * domain registered via the API — see ensurePaymentMethodDomain.
 */
export async function GET() {
  const res = await fetch(STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL, {
    next: { revalidate: 86400 },
  });

  if (!res.ok) {
    return new Response("Not found", { status: 404 });
  }

  const text = await res.text();
  return new Response(text, {
    headers: {
      "Content-Type": "text/plain",
      "Cache-Control": "public, max-age=86400",
    },
  });
}
