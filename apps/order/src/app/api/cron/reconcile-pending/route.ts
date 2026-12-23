export const dynamic = "force-dynamic";
// The extra checks run after the response, up to ~45s into the minute, and a
// slow gateway can add to that. Stated so a lower project default can't cut in.
export const maxDuration = 300;

import { NextRequest, NextResponse, after } from "next/server";
import * as Sentry from "@sentry/nextjs";
import Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { earnLoyaltyPoints, deductLoyaltyPoints } from "@/lib/loyalty/points";
import { checkCronAuth } from "@celsius/shared";
import { queryOrderCheckout } from "@/lib/payments/checkout-query";
import { mayAlsoBePaidOnStripe, shouldAskHostedGateway } from "@/lib/payments/settle-route";
import { markRmOrderPaid, markRmOrderFailed } from "@/lib/revenue-monster/order-status";
import { FAST_PASS_MAX_AGE_MS, FAST_PASS_MIN_AGE_MS, runFastPasses } from "@/lib/payments/fast-settle";
import {
  lookupConnectedAccountId,
  stripeAccountRequestOptions,
} from "@/lib/payments/stripe-connect";

// Finds "pending" orders between 45s and 55 minutes old and reconciles them
// against Stripe (and Revenue Monster) — covers wallet/card confirms where the
// gateway webhook never fired. The 45s floor (was 2 min) is the safety net for
// customers who close the app/browser before the on-screen poll
// (_OrderTrackingView / pickup-native) settles the order; both the cron and the
// poll are idempotent (gated on status=pending), so they can't double-process.
// Older rows are left to /api/cron/expire-orders, which fails them at 60 min.

function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return null;
  return new Stripe(key, { apiVersion: "2026-03-25.dahlia" });
}

type OrderLite = {
  id: string;
  order_number: string;
  status: string;
  store_id: string;
  loyalty_id: string | null;
  loyalty_points_earned: number | null;
  reward_id: string | null;
  payment_method: string | null;
  payment_checkout_id: string | null;
  total: number | null;
};

export async function GET(request: NextRequest) {
  const cronAuth = checkCronAuth(request.headers);
  if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });

  // Heartbeat: this cron settles payments and fails silently into logs
  // otherwise (docs/monitoring-setup.md). withMonitor upserts the Sentry
  // Cron Monitor on first check-in and alerts on missed windows or thrown
  // errors — config errors below throw (instead of returning 500 directly)
  // so they register as failed runs, not healthy ones.
  //
  // The closing ok/error check-in is captured just before the response
  // returns, and on Vercel the function can freeze before the transport
  // sends it — Sentry then reports the run as timed out even though it
  // returned 200 (~7% of runs; CELSIUS-OPS-18). after() keeps the function
  // alive past the response so the check-in envelope actually leaves.
  after(() => Sentry.flush(2000));

  // Check again at about 15, 30 and 45 seconds, after this response, so the
  // monitor above still times only the full sweep. See fast-settle.ts.
  const startedAt = Date.now();
  after(() => runFastPasses({
    startedAt,
    pass: settleRecentHostedOrders,
    onError: (err) => console.error("[reconcile-pending] fast pass failed", err),
  }));

  try {
    return await Sentry.withMonitor("reconcile-pending", () => runReconcile(), {
      schedule: { type: "crontab", value: "* * * * *" },
      checkinMargin: 5,
      maxRuntime: 10,
      timezone: "Etc/UTC",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "reconcile-pending failed" },
      { status: 500 },
    );
  }
}

/**
 * Settle recent hosted-checkout orders the gateway now reports as paid.
 * Settle-only: failing an order stays with the full sweep, so checking more
 * often can never cut off a customer who is still paying. Safe to overlap with
 * the webhook, the poll or the next run: markRmOrderPaid only moves a row that
 * is still pending or failed.
 */
async function settleRecentHostedOrders(): Promise<void> {
  const now = Date.now();
  const { data, error } = await getSupabaseAdmin()
    .from("orders")
    .select("id, order_number, store_id, payment_checkout_id, total")
    // "failed" too: a retry after a failed attempt pays on a failed row.
    .in("status", ["pending", "failed"])
    .not("payment_checkout_id", "is", null)
    .lt("created_at", new Date(now - FAST_PASS_MIN_AGE_MS).toISOString())
    .gt("created_at", new Date(now - FAST_PASS_MAX_AGE_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(error.message);

  const orders = (data ?? []) as Pick<OrderLite, "id" | "order_number" | "store_id" | "payment_checkout_id" | "total">[];
  const CONCURRENCY = 6;
  for (let i = 0; i < orders.length; i += CONCURRENCY) {
    await Promise.all(orders.slice(i, i + CONCURRENCY).map(async (order) => {
      if (!order.payment_checkout_id) return;
      try {
        const r = await queryOrderCheckout({
          payment_checkout_id: order.payment_checkout_id,
          store_id: order.store_id,
          total: order.total,
        });
        if (r.status === "SUCCESS") {
          await markRmOrderPaid({ orderId: order.id }, r.transactionId, "cron_fast");
        }
      } catch (err) {
        console.warn(`[reconcile-pending] fast pass: ${order.order_number}`, err instanceof Error ? err.message : err);
      }
    }));
  }
}

async function runReconcile(): Promise<NextResponse> {
  // Stripe is optional: with it unconfigured (retired in favour of iPay88 /
  // RM), Stripe-routed rows are counted unresolved instead of failing the
  // whole sweep — which would also stop hosted-checkout orders settling.
  const stripe = getStripe();

  const supabase = getSupabaseAdmin();
  const now      = Date.now();
  const olderThan  = new Date(now - 45 * 1000).toISOString();
  const youngerThan = new Date(now - 55 * 60 * 1000).toISOString();

  // "failed" rows are swept too: a customer can retry payment on the same
  // order after a failed attempt, so money can land on an order already
  // flipped to failed (the C-9782 card→FPX case). reconcileRmOrder re-asks
  // RM and markRmOrderPaid accepts failed → paid; the Stripe branch below
  // still only transitions pending rows, so failed non-RM orders are
  // skipped in the loop.
  const { data: pending, error } = await supabase
    .from("orders")
    .select("id, order_number, status, store_id, loyalty_id, loyalty_points_earned, reward_id, payment_method, payment_checkout_id, total")
    .in("status", ["pending", "failed"])
    .lt("created_at", olderThan)
    .gt("created_at", youngerThan);

  if (error) {
    throw new Error(error.message);
  }

  const orders = (pending ?? []) as OrderLite[];
  const result = { checked: orders.length, advanced: 0, failed: 0, unresolved: 0 };

  for (const order of orders) {
    try {
      // RM-routed orders are reconciled against Revenue Monster's
      // Query Payment Checkout endpoint via the same code path the
      // order-page poll uses. Webhooks are best-effort on RM Direct
      // mode, so this catches the dropped-webhook case for any RM
      // method (TNG, FPX, Boost, ShopeePay, GrabPay, DuitNow, card).
      //
      // iPay88-routed orders (payment_checkout_id "ipay88:<RefNo>", any
      // method incl. Apple/Google Pay) take the same branch — the query
      // dispatches to iPay88's Requery. UNPAID (no paid record yet) is left
      // alone here; the customer may still be on iPay88's page.
      //
      // Routed on the checkout id, not the method: an order placed with Apple
      // Pay and switched to FPX is paid at RM (see settle-route.ts).
      if (shouldAskHostedGateway(order)) {
        const askStripeToo = mayAlsoBePaidOnStripe(order);
        if (!order.payment_checkout_id) {
          result.unresolved += 1;
          continue;
        }
        const rm = await queryOrderCheckout({
          payment_checkout_id: order.payment_checkout_id,
          store_id: order.store_id,
          total: order.total,
        }).catch((err) => {
          // A gateway timeout must not stop us asking Stripe below.
          if (askStripeToo) return null;
          throw err;
        });
        if (rm?.status === "SUCCESS") {
          const paid = await markRmOrderPaid({ orderId: order.id }, rm.transactionId, "cron");
          if (paid) result.advanced += 1;
          else      result.unresolved += 1;
          continue;
        }
        // Latest pick is a Stripe wallet: fall through to the Stripe check
        // instead of failing the order on its abandoned hosted checkout.
        if (!askStripeToo) {
          if (rm?.status === "FAILED" || rm?.status === "CANCELLED" || rm?.status === "EXPIRED") {
            // No-op for rows already failed (markRmOrderFailed is gated on
            // status='pending'); only counts a fresh pending → failed flip.
            if (order.status === "pending") {
              await markRmOrderFailed(
                { orderId: order.id },
                `${rm.gateway === "ipay88" ? "ipay88" : "rm"}_${rm.status.toLowerCase()}`,
              );
              result.failed += 1;
            }
          } else {
            result.unresolved += 1;
          }
          continue;
        }
      }

      // Failed Stripe orders are swept too: payment_failed fires on a
      // declined first attempt while the customer can still retry the same
      // intent, so a late success can land on a row already flipped to
      // failed. Only the succeeded branch below may touch them.

      if (!stripe) {
        result.unresolved += 1;
        continue;
      }

      // Stripe indexes metadata for search within a few seconds of intent creation.
      const stripeAccountId = await lookupConnectedAccountId(supabase, order.store_id);
      const search = await stripe.paymentIntents.search(
        {
          query: `metadata['orderId']:'${order.id}'`,
          limit: 1,
        },
        stripeAccountRequestOptions(stripeAccountId),
      );
      const intent = search.data[0];

      if (!intent) {
        result.unresolved += 1;
        continue;
      }

      if (intent.status === "succeeded") {
        const { data: updated } = await supabase
          .from("orders")
          .update({
            status: "preparing",
            payment_provider_ref: intent.id,
            payment_failure_reason: null,
          } as Record<string, unknown>)
          .eq("id", order.id)
          // failed → preparing rescue: money received always wins. No-op
          // for already-settled rows so points can't double-earn.
          .in("status", ["pending", "failed"])
          .select("id")
          .maybeSingle();

        if (updated) {
          if (order.loyalty_id) {
            // Awaited (was fire-and-forget): a cron has no response to
            // hurry back to, and an unobserved rejection here meant the
            // reconciler itself could silently fail to reconcile.
            if ((order.loyalty_points_earned ?? 0) > 0) {
              await earnLoyaltyPoints(order.loyalty_id, order.id, order.loyalty_points_earned ?? 0, order.store_id);
            }
            if (order.reward_id) {
              await deductLoyaltyPoints(order.loyalty_id, order.reward_id, order.store_id);
            }
          }
          result.advanced += 1;
        }
      } else if (
        intent.status === "canceled" ||
        (intent.status === "requires_payment_method" && intent.last_payment_error != null)
      ) {
        // requires_payment_method ALONE doesn't mean rejected — it's also the
        // state of an intent the customer simply hasn't attempted yet (still
        // typing card details on the sheet). This cron sweeps orders as young
        // as 45s, so failing on bare requires_payment_method flipped live
        // checkouts to "failed" mid-payment (the C-HDLZ57 / C-VNXC42 class —
        // the success then landed on a failed row). Only treat it as failed
        // when Stripe records an actual declined attempt; otherwise fall
        // through to unresolved and let the next sweep look again.
        const reason = intent.status === "canceled"
          ? `cancelled${intent.cancellation_reason ? `: ${intent.cancellation_reason}` : ""}`
          : (intent.last_payment_error?.code
              ?? intent.last_payment_error?.decline_code
              ?? intent.last_payment_error?.message
              ?? "payment_failed");
        await supabase
          .from("orders")
          .update({ status: "failed", payment_failure_reason: reason } as Record<string, unknown>)
          .eq("id", order.id)
          .eq("status", "pending");
        result.failed += 1;
      } else {
        result.unresolved += 1;
      }
    } catch (err) {
      console.error("[reconcile-pending]", order.order_number, err);
      result.unresolved += 1;
    }
  }

  return NextResponse.json(result);
}
