// Server-side loaders for the Stripe outlet settlement tracker.
// `orders` is a raw Supabase table; settlement/fee/entity rows are Prisma.

import { prisma } from "@/lib/prisma";
import { getFinanceClient } from "@/lib/finance/supabase";
import { mytYmd } from "@/lib/inventory/myt-date";
import {
  SETTLED_ORDER_STATUSES,
  STRIPE_OUTLET_ENTITIES,
  STRIPE_STORE_IDS,
  isMissingRelationError,
  isStripeStoreId,
  mytPeriodBounds,
  summariseOutlet,
  toOrderSettlementRow,
  type OrderSettlementInput,
  type OrderSettlementRow,
  type OutletSettlementSummary,
  type PaidSettlementInput,
  type StripeOutletEntityInfo,
  type StripeStoreId,
} from "@/lib/finance/stripe-settlements";

type OrderRow = {
  id: string;
  order_number: string;
  store_id: string | null;
  created_at: string;
  payment_method: string | null;
  payment_provider_ref: string | null;
  total: number;
  status: string;
};

type FeeCacheRow = {
  orderId: string;
  stripeFeeRm: { toString(): string } | number;
  stripeNetRm: { toString(): string } | number;
  refundedRm: { toString(): string } | number;
  paymentMethodType: string | null;
  syncedAt: Date;
};

function num(v: { toString(): string } | number): number {
  return Number(v);
}

export async function loadOutletEntities(): Promise<Record<StripeStoreId, StripeOutletEntityInfo>> {
  const fallback = { ...STRIPE_OUTLET_ENTITIES };
  try {
    const rows = await prisma.stripeOutletEntity.findMany();
    for (const r of rows) {
      if (!isStripeStoreId(r.storeId)) continue;
      fallback[r.storeId] = {
        storeId: r.storeId,
        outletCode: r.outletCode,
        displayName: r.displayName,
        legalName: r.legalName,
        registrationNo: r.registrationNo,
        maybankAccount: r.maybankAccount,
        isHqPayoutAccount: r.isHqPayoutAccount,
      };
    }
  } catch (err) {
    if (!isMissingRelationError(err)) throw err;
  }
  return fallback;
}

export async function fetchStripeOrders(from: string, to: string): Promise<OrderRow[]> {
  const { start, end } = mytPeriodBounds(from, to);
  const supabase = getFinanceClient();
  const pageSize = 1000;
  const out: OrderRow[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("orders")
      .select("id, order_number, store_id, created_at, payment_method, payment_provider_ref, total, status")
      .like("payment_provider_ref", "pi_%")
      .in("status", [...SETTLED_ORDER_STATUSES])
      .gte("created_at", start.toISOString())
      .lte("created_at", end.toISOString())
      .order("created_at", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as OrderRow[];
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out.filter((o) => isStripeStoreId(o.store_id));
}

export async function earliestStripeOrderYmd(): Promise<string | null> {
  const supabase = getFinanceClient();
  const { data, error } = await supabase
    .from("orders")
    .select("created_at")
    .like("payment_provider_ref", "pi_%")
    .in("status", [...SETTLED_ORDER_STATUSES])
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) throw new Error(error.message);
  const created = (data?.[0] as { created_at?: string } | undefined)?.created_at;
  if (!created) return null;
  return mytYmd(new Date(created));
}

async function loadFeeCache(orderIds: string[]): Promise<Map<string, FeeCacheRow>> {
  const map = new Map<string, FeeCacheRow>();
  if (orderIds.length === 0) return map;
  try {
    const rows = await prisma.stripeOrderFeeCache.findMany({
      where: { orderId: { in: orderIds } },
    });
    for (const r of rows) map.set(r.orderId, r);
  } catch (err) {
    if (!isMissingRelationError(err)) throw err;
  }
  return map;
}

async function loadSettlements(): Promise<PaidSettlementInput[]> {
  try {
    const rows = await prisma.stripeOutletSettlement.findMany({
      orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    });
    return rows.map((r) => ({
      id: r.id,
      storeId: r.storeId,
      periodStart: r.periodStart.toISOString(),
      periodEnd: r.periodEnd.toISOString(),
      netAmountRm: num(r.netAmountRm),
      status: r.status,
    }));
  } catch (err) {
    if (isMissingRelationError(err)) return [];
    throw err;
  }
}

export type SettlementHistoryRow = {
  id: string;
  storeId: string;
  periodStart: string;
  periodEnd: string;
  orderCount: number;
  grossAmountRm: number;
  stripeFeesRm: number;
  refundsRm: number;
  netAmountRm: number;
  status: string;
  paidAt: string | null;
  bankReference: string | null;
  paidToAccount: string | null;
  notes: string | null;
  createdBy: string;
  paidBy: string | null;
  createdAt: string;
};

export async function loadSettlementHistory(): Promise<SettlementHistoryRow[]> {
  try {
    const rows = await prisma.stripeOutletSettlement.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 200,
    });
    return rows.map((r) => ({
      id: r.id,
      storeId: r.storeId,
      periodStart: r.periodStart.toISOString(),
      periodEnd: r.periodEnd.toISOString(),
      orderCount: r.orderCount,
      grossAmountRm: num(r.grossAmountRm),
      stripeFeesRm: num(r.stripeFeesRm),
      refundsRm: num(r.refundsRm),
      netAmountRm: num(r.netAmountRm),
      status: r.status,
      paidAt: r.paidAt ? r.paidAt.toISOString() : null,
      bankReference: r.bankReference,
      paidToAccount: r.paidToAccount,
      notes: r.notes,
      createdBy: r.createdBy,
      paidBy: r.paidBy,
      createdAt: r.createdAt.toISOString(),
    }));
  } catch (err) {
    if (isMissingRelationError(err)) return [];
    throw err;
  }
}

export async function tablesReady(): Promise<boolean> {
  try {
    await prisma.stripeOutletEntity.findFirst({ select: { storeId: true } });
    return true;
  } catch (err) {
    if (isMissingRelationError(err)) return false;
    throw err;
  }
}

export async function buildSettlementReport(from: string, to: string): Promise<{
  orders: OrderSettlementRow[];
  outlets: OutletSettlementSummary[];
  unsyncedCount: number;
  lastSyncedAt: string | null;
  stripeConfigured: boolean;
  tablesReady: boolean;
}> {
  const [rawOrders, entities, settlements, ready] = await Promise.all([
    fetchStripeOrders(from, to),
    loadOutletEntities(),
    loadSettlements(),
    tablesReady(),
  ]);
  const cache = await loadFeeCache(rawOrders.map((o) => o.id));
  const orders = rawOrders.map((o) => {
    const cached = cache.get(o.id);
    const input: OrderSettlementInput = {
      orderId: o.id,
      orderNumber: o.order_number,
      storeId: o.store_id ?? "",
      createdAt: o.created_at,
      paymentMethod: o.payment_method,
      grossSen: Number(o.total) || 0,
      feeCache: cached
        ? {
            stripeFeeRm: num(cached.stripeFeeRm),
            stripeNetRm: num(cached.stripeNetRm),
            refundedRm: num(cached.refundedRm),
            paymentMethodType: cached.paymentMethodType,
          }
        : null,
    };
    return toOrderSettlementRow(input);
  });

  const outlets = STRIPE_STORE_IDS.map((storeId) =>
    summariseOutlet({
      storeId,
      entity: entities[storeId],
      orders,
      settlements,
      from,
      to,
    }),
  );

  let lastSyncedAt: string | null = null;
  for (const row of cache.values()) {
    const iso = row.syncedAt.toISOString();
    if (!lastSyncedAt || iso > lastSyncedAt) lastSyncedAt = iso;
  }

  return {
    orders,
    outlets,
    unsyncedCount: orders.filter((o) => !o.feesSynced).length,
    lastSyncedAt,
    stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim()),
    tablesReady: ready,
  };
}
