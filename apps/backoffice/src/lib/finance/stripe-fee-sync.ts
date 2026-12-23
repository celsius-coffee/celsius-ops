// Pull exact Stripe balance_transaction fee/net and refunds for pickup-app
// PaymentIntents, then cache them. Batched to stay under Stripe rate limits.

import { prisma } from "@/lib/prisma";
import { fetchStripeOrders } from "@/lib/finance/stripe-settlements-data";
import { isMissingRelationError, senToRm } from "@/lib/finance/stripe-settlements";

const STRIPE_API = "https://api.stripe.com/v1";
const BATCH_SIZE = 8;
const BATCH_PAUSE_MS = 250;

type StripeBalanceTxn = {
  id?: string;
  fee?: number;
  net?: number;
  amount?: number;
  exchange_rate?: number | null;
  payout?: string | { id?: string } | null;
};

type StripeCharge = {
  id?: string;
  amount?: number;
  amount_refunded?: number;
  payment_method_details?: { type?: string } | null;
  balance_transaction?: string | StripeBalanceTxn | null;
};

type StripePaymentIntent = {
  id: string;
  latest_charge?: string | StripeCharge | null;
  last_payment_error?: unknown;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripeKey(): string | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  return key || null;
}

async function stripeGet<T>(path: string, key: string, attempt = 0): Promise<T> {
  const res = await fetch(`${STRIPE_API}${path}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      "Stripe-Version": "2024-06-20",
    },
  });
  if (res.status === 429 && attempt < 4) {
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) ? retryAfter * 1000 : 500 * 2 ** attempt);
    return stripeGet<T>(path, key, attempt + 1);
  }
  const body = (await res.json()) as T & { error?: { message?: string } };
  if (!res.ok) {
    throw new Error(body.error?.message ?? `Stripe ${res.status} for ${path}`);
  }
  return body;
}

function payoutIdOf(txn: StripeBalanceTxn | null): string | null {
  if (!txn?.payout) return null;
  return typeof txn.payout === "string" ? txn.payout : txn.payout.id ?? null;
}

export type SyncResult = {
  stripeConfigured: boolean;
  scanned: number;
  synced: number;
  skipped: number;
  failed: number;
  errors: string[];
  lastSyncedAt: string | null;
};

export async function syncStripeFees(opts: {
  from: string;
  to: string;
  force?: boolean;
}): Promise<SyncResult> {
  const key = stripeKey();
  if (!key) {
    return {
      stripeConfigured: false,
      scanned: 0,
      synced: 0,
      skipped: 0,
      failed: 0,
      errors: ["STRIPE_SECRET_KEY is not set on this deployment"],
      lastSyncedAt: null,
    };
  }

  const orders = await fetchStripeOrders(opts.from, opts.to);
  let existing = new Set<string>();
  try {
    const cached = await prisma.stripeOrderFeeCache.findMany({
      where: { orderId: { in: orders.map((o) => o.id) } },
      select: { orderId: true },
    });
    existing = new Set(cached.map((c) => c.orderId));
  } catch (err) {
    if (isMissingRelationError(err)) {
      throw new Error("Stripe settlement tables are not applied yet. Apply the SQL migration first.");
    }
    throw err;
  }

  const todo = orders.filter((o) => opts.force || !existing.has(o.id));
  let synced = 0;
  let failed = 0;
  const errors: string[] = [];

  for (let i = 0; i < todo.length; i += BATCH_SIZE) {
    const batch = todo.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (order) => {
        const piId = order.payment_provider_ref;
        if (!piId) return { ok: false as const, error: `${order.order_number}: missing PaymentIntent` };
        try {
          const pi = await stripeGet<StripePaymentIntent>(
            `/payment_intents/${encodeURIComponent(piId)}?expand[]=latest_charge.balance_transaction`,
            key,
          );
          const charge = pi.latest_charge && typeof pi.latest_charge !== "string" ? pi.latest_charge : null;
          if (!charge) {
            return { ok: false as const, error: `${order.order_number}: no charge on ${piId}` };
          }
          let txn: StripeBalanceTxn | null =
            charge.balance_transaction && typeof charge.balance_transaction !== "string"
              ? charge.balance_transaction
              : null;
          if (!txn && typeof charge.balance_transaction === "string") {
            txn = await stripeGet<StripeBalanceTxn>(
              `/balance_transactions/${encodeURIComponent(charge.balance_transaction)}`,
              key,
            );
          }
          const feeSen = Number(txn?.fee ?? 0);
          const netSen = Number(txn?.net ?? (Number(charge.amount ?? order.total) - feeSen));
          const refundedSen = Number(charge.amount_refunded ?? 0);
          await prisma.stripeOrderFeeCache.upsert({
            where: { orderId: order.id },
            create: {
              orderId: order.id,
              paymentIntentId: piId,
              storeId: order.store_id ?? "",
              stripeFeeRm: senToRm(feeSen),
              stripeNetRm: senToRm(netSen),
              refundedRm: senToRm(refundedSen),
              paymentMethodType: charge.payment_method_details?.type ?? order.payment_method,
              payoutId: payoutIdOf(txn),
              exchangeRate: txn?.exchange_rate ?? null,
              syncedAt: new Date(),
            },
            update: {
              paymentIntentId: piId,
              storeId: order.store_id ?? "",
              stripeFeeRm: senToRm(feeSen),
              stripeNetRm: senToRm(netSen),
              refundedRm: senToRm(refundedSen),
              paymentMethodType: charge.payment_method_details?.type ?? order.payment_method,
              payoutId: payoutIdOf(txn),
              exchangeRate: txn?.exchange_rate ?? null,
              syncedAt: new Date(),
            },
          });
          return { ok: true as const };
        } catch (err) {
          return {
            ok: false as const,
            error: `${order.order_number}: ${err instanceof Error ? err.message : String(err)}`,
          };
        }
      }),
    );
    for (const r of results) {
      if (r.ok) synced += 1;
      else {
        failed += 1;
        if (errors.length < 12) errors.push(r.error);
      }
    }
    if (i + BATCH_SIZE < todo.length) await sleep(BATCH_PAUSE_MS);
  }

  return {
    stripeConfigured: true,
    scanned: orders.length,
    synced,
    skipped: orders.length - todo.length,
    failed,
    errors,
    lastSyncedAt: new Date().toISOString(),
  };
}

export function extractFeeSnapshot(charge: {
  amount?: number;
  amount_refunded?: number;
  fee?: number;
  net?: number;
}): { stripeFeeRm: number; stripeNetRm: number; refundedRm: number } {
  const feeSen = Number(charge.fee ?? 0);
  const amountSen = Number(charge.amount ?? 0);
  const netSen = Number(charge.net ?? amountSen - feeSen);
  return {
    stripeFeeRm: senToRm(feeSen),
    stripeNetRm: senToRm(netSen),
    refundedRm: senToRm(Number(charge.amount_refunded ?? 0)),
  };
}
