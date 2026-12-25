export const dynamic = "force-dynamic";
export const maxDuration = 60;

import { NextRequest, NextResponse, after } from "next/server";
import * as Sentry from "@sentry/nextjs";
import Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { checkCronAuth } from "@celsius/shared";
import {
  connectedAccountForDirectCharge,
  stripeAccountRequestOptions,
  type OutletStripeRow,
} from "@/lib/payments/stripe-connect";
import { ensureWalletDomain, outletsWithFailingWallets, type WalletOrder } from "@/lib/payments/wallet-domains";

const WINDOW_MS = 24 * 60 * 60 * 1000;
/** Younger orders may still be mid-payment. */
const SETTLE_MS = 15 * 60 * 1000;

// Runs every 15 minutes. Registers the order site for Apple/Google Pay on every
// Stripe account in use (so a newly onboarded outlet is covered without anyone
// remembering to), and raises a Sentry issue when a wallet is not usable or an
// outlet's wallet orders mostly go unpaid. See lib/payments/wallet-domains.ts.
export async function GET(request: NextRequest) {
  const cronAuth = checkCronAuth(request.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });

  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return NextResponse.json({ skipped: "Stripe not configured" });

  after(() => Sentry.flush(2000));

  const stripe = new Stripe(key, { apiVersion: "2026-03-25.dahlia" });
  const domainName = new URL(
    (process.env.NEXT_PUBLIC_BASE_URL ?? "https://order.celsiuscoffee.com").trim(),
  ).hostname;
  const supabase = getSupabaseAdmin();

  const { data: outlets, error } = await supabase
    .from("outlet_settings")
    .select("store_id, stripe_account_id, stripe_onboarded");
  if (error) {
    Sentry.captureException(new Error(`[wallet-domains] outlets: ${error.message}`));
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // null = the platform (HQ) account.
  const accounts = new Set<string | null>([null]);
  for (const row of (outlets ?? []) as OutletStripeRow[]) {
    accounts.add(connectedAccountForDirectCharge(row.store_id, row));
  }

  const domains: Array<{ account: string; registered: boolean; problem: string | null }> = [];
  for (const accountId of accounts) {
    const account = accountId ?? "platform";
    const result = await ensureWalletDomain(
      stripe.paymentMethodDomains,
      domainName,
      stripeAccountRequestOptions(accountId),
    ).catch((err: unknown) => ({
      registered: false,
      problem: err instanceof Error ? err.message : String(err),
    }));
    domains.push({ account, ...result });
    if (result.registered) console.log(`[wallet-domains] registered ${domainName} on ${account}`);
    if (result.problem) {
      Sentry.withScope((scope) => {
        scope.setLevel("error");
        scope.setFingerprint(["wallet-domain", account]);
        Sentry.captureMessage(
          `[wallet-domains] Apple/Google Pay may be missing on the web checkout for ${account}: ${result.problem}`,
        );
      });
    }
  }

  const now = Date.now();
  const { data: recent, error: ordersError } = await supabase
    .from("orders")
    .select("store_id, payment_provider_ref")
    .eq("source", "web_qr")
    .in("payment_method", ["wallet", "apple_pay", "google_pay"])
    .gt("created_at", new Date(now - WINDOW_MS).toISOString())
    .lt("created_at", new Date(now - SETTLE_MS).toISOString());
  if (ordersError) console.error("[wallet-domains] could not read orders:", ordersError.message);

  const failing = outletsWithFailingWallets((recent ?? []) as WalletOrder[]);
  for (const f of failing) {
    Sentry.withScope((scope) => {
      scope.setLevel("error");
      scope.setTag("store_id", f.storeId);
      scope.setFingerprint(["wallet-orders-failing", f.storeId, new Date(now).toISOString().slice(0, 10)]);
      Sentry.captureMessage(
        `[wallet-domains] ${f.storeId}: only ${f.paid} of ${f.orders} Apple/Google Pay web orders were paid in 24h`,
      );
    });
  }

  return NextResponse.json({ domain: domainName, domains, failing });
}
