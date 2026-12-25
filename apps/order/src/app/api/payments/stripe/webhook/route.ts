import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import Stripe from "stripe";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { earnLoyaltyPoints, deductLoyaltyPoints } from "@/lib/loyalty/points";
import { applyOrderV2Hooks } from "@/lib/loyalty/v2";
import { notifyOrderPreparing } from "@/lib/push/templates";
import { shouldHoldForScheduled } from "@/lib/revenue-monster/order-status";
import {
  confirmCartBookingFromPaymentIntent,
  confirmCartBookingPayment,
} from "@/lib/cart-bookings";
import { SUPERSEDED_REASON } from "@/lib/payments/stripe-intents";
import {
  isAccountReadyForDirectCharges,
  webhookSigningSecrets,
} from "@/lib/payments/stripe-connect";

export const preferredRegion = "iad1";

function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  return new Stripe(key, { apiVersion: "2026-03-25.dahlia" });
}

function constructStripeEvent(body: string, signature: string): Stripe.Event {
  const stripe = getStripe();
  const secrets = webhookSigningSecrets();
  if (secrets.length === 0) {
    throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  }
  let lastError: unknown;
  for (const secret of secrets) {
    try {
      return stripe.webhooks.constructEvent(body, signature, secret);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Invalid signature");
}

async function settlePaidStripeOrder(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  orderId: string,
  paymentRef: string,
) {
  // Peek for pickup_at + outlet prep_time so we can hold the row
  // in "paid" for scheduled pickups instead of jumping straight
  // to "preparing". Mirrors the RM + confirm-stripe paths.
  const { data: peek } = await supabase
    .from("orders")
    .select("store_id, pickup_at")
    .eq("id", orderId)
    .maybeSingle();
  let prepTimeMins = 10;
  if ((peek as { store_id?: string | null } | null)?.store_id) {
    const { data: outlet } = await supabase
      .from("outlet_settings")
      .select("pickup_time_mins")
      .eq("store_id", (peek as { store_id: string }).store_id)
      .maybeSingle();
    const ptm = (outlet as { pickup_time_mins?: number } | null)?.pickup_time_mins;
    if (typeof ptm === "number" && ptm > 0) prepTimeMins = ptm;
  }
  const pickupAt = (peek as { pickup_at?: string | null } | null)?.pickup_at ?? null;
  const scheduled = shouldHoldForScheduled(pickupAt, prepTimeMins);
  const nextStatus = scheduled ? "paid" : "preparing";

  const { data: order } = await supabase
    .from("orders")
    .update({
      status:               nextStatus,
      payment_provider_ref: paymentRef,
      payment_failure_reason: null,
    } as Record<string, unknown>)
    .eq("id", orderId)
    // "failed" settles too: payment_failed fires on a declined FIRST
    // attempt while the customer is still on the payment sheet, so a
    // successful retry on the same intent lands after we've already
    // flipped the order to failed. Money received always wins (same
    // rule as markRmOrderPaid). Still a no-op for preparing/paid rows,
    // so duplicate deliveries don't double-earn points.
    .in("status", ["pending", "failed"])
    .select("loyalty_id, loyalty_points_earned, reward_id, wallet_voucher_id, store_id, order_number, customer_phone, created_at")
    .single();

  if (order?.loyalty_id) {
    const outletId = order.store_id as string;
    if ((order.loyalty_points_earned as number) > 0) {
      await earnLoyaltyPoints(
        order.loyalty_id,
        orderId,
        order.loyalty_points_earned as number,
        outletId,
      );
    }
    if (order.reward_id) {
      const ok = await deductLoyaltyPoints(
        order.loyalty_id,
        order.reward_id as string,
        outletId,
      );
      if (!ok) {
        console.error(
          `[loyalty] Stripe webhook: FAILED to deduct points for order=${orderId} reward=${order.reward_id} — RECONCILE MANUALLY`,
        );
      }
    }

    const loyaltyId = order.loyalty_id as string;
    const orderCreatedAt = (order.created_at as string) ?? new Date().toISOString();
    const walletVoucherId = (order.wallet_voucher_id as string | null) ?? null;
    after(async () => {
      await applyOrderV2Hooks({
        memberId: loyaltyId,
        orderId,
        outletId,
        orderCreatedAt,
        walletVoucherId,
      });
    });
  }

  if (order && !scheduled) {
    const orderRow = order as { order_number: string; customer_phone: string | null };
    after(async () => {
      await notifyOrderPreparing({
        orderId,
        orderNumber:   orderRow.order_number,
        customerPhone: orderRow.customer_phone,
      }).catch((e) => console.warn("[push] order_preparing webhook", e));
    });
  }
}

async function syncConnectedAccountOnboarding(
  supabase: ReturnType<typeof getSupabaseAdmin>,
  accountId: string,
  account?: { charges_enabled?: boolean | null; payouts_enabled?: boolean | null },
) {
  const snapshot = account ?? await getStripe().accounts.retrieve(accountId);
  const ready = isAccountReadyForDirectCharges(snapshot);
  const { error } = await supabase
    .from("Outlet")
    .update({
      stripeOnboarded: ready,
      updatedAt: new Date().toISOString(),
    } as Record<string, unknown>)
    .eq("stripeAccountId", accountId);
  if (error) {
    console.error("[stripe-connect] failed to sync stripe_onboarded", accountId, error.message);
  }
}

export async function POST(request: NextRequest) {
  const body      = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";

  let event: Stripe.Event;
  try {
    event = constructStripeEvent(body, signature);
  } catch (err) {
    console.error("Stripe webhook signature error:", err);
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  const supabase = getSupabaseAdmin();

  if (event.type === "account.updated") {
    const account = event.data.object as Stripe.Account;
    const accountId = event.account ?? account.id;
    if (accountId) await syncConnectedAccountOnboarding(supabase, accountId, account);
    return NextResponse.json({ received: true });
  }

  const eventType = event.type as string;
  if (
    eventType === "v2.core.account[configuration.merchant].capability_status_updated" ||
    eventType === "v2.core.account[requirements].updated"
  ) {
    const related = (event as unknown as { related_object?: { id?: string } }).related_object;
    const accountId = related?.id ?? event.account;
    if (accountId) await syncConnectedAccountOnboarding(supabase, accountId);
    return NextResponse.json({ received: true });
  }

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.metadata?.kind === "cart_booking") {
      await confirmCartBookingPayment(session);
      return NextResponse.json({ received: true });
    }
    if (event.type !== "checkout.session.completed") {
      return NextResponse.json({ received: true });
    }
    const orderId = session.metadata?.orderId;
    const paid = session.payment_status === "paid" || session.status === "complete";
    if (orderId && paid) {
      const paymentRef =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id ?? session.id;
      await settlePaidStripeOrder(supabase, orderId, paymentRef);
      return NextResponse.json({ received: true });
    }
  }

  if (event.type === "payment_intent.succeeded") {
    const intent  = event.data.object as Stripe.PaymentIntent;
    if (intent.metadata?.kind === "cart_booking") {
      await confirmCartBookingFromPaymentIntent(intent);
      return NextResponse.json({ received: true });
    }
    const orderId = intent.metadata?.orderId;
    if (orderId) {
      await settlePaidStripeOrder(supabase, orderId, intent.id);
    }
  }

  if (event.type === "payment_intent.payment_failed" || event.type === "payment_intent.canceled") {
    const intent  = event.data.object as Stripe.PaymentIntent;
    const orderId = intent.metadata?.orderId;
    // We cancelled it because the customer picked another payment method; the
    // order is still being paid for, so it must not be failed.
    const superseded =
      event.type === "payment_intent.canceled" && intent.cancellation_reason === SUPERSEDED_REASON;
    if (orderId && !superseded) {
      // Capture WHY: Stripe's decline code/message on a failure, or the
      // cancellation reason (often the customer dismissing the Apple/Google
      // Pay sheet). Surfaced in the backoffice so a failure isn't a mystery.
      const reason =
        event.type === "payment_intent.canceled"
          ? `cancelled${intent.cancellation_reason ? `: ${intent.cancellation_reason}` : ""}`
          : (intent.last_payment_error?.code
              ?? intent.last_payment_error?.decline_code
              ?? intent.last_payment_error?.message
              ?? "payment_failed");
      await supabase
        .from("orders")
        .update({ status: "failed", payment_failure_reason: reason } as Record<string, unknown>)
        .eq("id", orderId)
        .eq("status", "pending");
    }
  }

  return NextResponse.json({ received: true });
}
