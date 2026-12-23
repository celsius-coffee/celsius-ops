import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  orders: [] as Record<string, unknown>[],
  query: vi.fn(),
  paid: vi.fn(),
}));

vi.mock("next/server", async (orig) => ({ ...(await orig<object>()), after: () => {} }));
vi.mock("@sentry/nextjs", () => ({ flush: vi.fn(), withMonitor: (_: string, fn: () => unknown) => fn() }));
vi.mock("@celsius/shared", () => ({ checkCronAuth: () => ({ ok: true }) }));
vi.mock("@/lib/loyalty/points", () => ({ earnLoyaltyPoints: vi.fn(), deductLoyaltyPoints: vi.fn() }));
vi.mock("@/lib/payments/checkout-query", () => ({ queryOrderCheckout: m.query }));
vi.mock("@/lib/revenue-monster/order-status", () => ({ markRmOrderPaid: m.paid, markRmOrderFailed: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdmin: () => ({
    from: () => {
      let statuses: unknown[] = [];
      const q = {
        select: () => q,
        in: (_: string, v: unknown[]) => ((statuses = v), q),
        eq: (_: string, v: unknown) => ((statuses = [v]), q),
        lt: () => q,
        gt: () => q,
        limit: () => q,
        then: (ok: (r: unknown) => unknown) =>
          Promise.resolve({ data: m.orders.filter((o) => statuses.includes(o.status)), error: null }).then(ok),
      };
      return q;
    },
  }),
}));

import { NextRequest } from "next/server";
import { GET } from "./route";

const order = (status: string) => ({
  id: "o1", order_number: "C-1", status, store_id: "conezion",
  payment_method: "fpx", payment_checkout_id: "123", total: 1490,
});
async function run() {
  const res = GET(new NextRequest("https://order.example/api/cron/reconcile-pending"));
  await vi.advanceTimersByTimeAsync(60_000);
  return (await res).json();
}

describe("reconcile-pending repeats while a payment is outstanding", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    m.query.mockReset().mockResolvedValue({ status: "PENDING", transactionId: null });
    m.paid.mockReset().mockImplementation(async () => ((m.orders = [order("preparing")]), { orderId: "o1" }));
  });
  afterEach(() => vi.useRealTimers());

  it("does one pass when nothing is waiting", async () => {
    m.orders = [];
    expect(await run()).toMatchObject({ passes: 1, checked: 0 });
  });

  it("settles a payment that lands between passes, then stops", async () => {
    m.orders = [order("pending")];
    m.query
      .mockResolvedValueOnce({ status: "PENDING", transactionId: null })
      .mockResolvedValueOnce({ status: "SUCCESS", transactionId: "t1" });
    expect(await run()).toMatchObject({ passes: 2, advanced: 1 });
    expect(m.paid).toHaveBeenCalledTimes(1);
  });

  it("stops at three passes", async () => {
    m.orders = [order("pending")];
    expect(await run()).toMatchObject({ passes: 3, advanced: 0 });
    expect(m.query).toHaveBeenCalledTimes(3);
  });

  it("checks failed orders once a minute only", async () => {
    m.orders = [order("failed")];
    expect(await run()).toMatchObject({ passes: 1 });
    expect(m.query).toHaveBeenCalledTimes(1);
  });
});
