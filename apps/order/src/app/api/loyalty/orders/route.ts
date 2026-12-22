import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import {
  readOrderHistorySession,
  signCustomerSession,
  STRICT_CUSTOMER_AUTH,
} from "@/lib/customer-jwt";
import { canonicalPhone } from "@/lib/phone";
import { historyOrFilter, resolveHistoryAccess } from "@/lib/order-history-access";

// GET /api/loyalty/orders?phone=+60xxx&limit=20
// Returns the customer's most recent orders, with line items, for the
// pickup app's Orders tab. Read-only.
//
// Identity is the Bearer session when one is present. A signature-valid
// token is accepted even after its 30-day exp: the app never refreshes
// the JWT, and rejecting it was showing paid orders as "No orders yet".
// The query phone is the lookup key only when strict auth is off and no
// session was sent.
//
// Response: { orders: [...], sessionToken?: string }
// sessionToken is set when the presented token is expired or within a
// week of expiry, so a client that stores it slides the session.

export async function GET(request: NextRequest) {
  const phoneParam = request.nextUrl.searchParams.get("phone");
  const limit = Math.min(
    50,
    Math.max(1, Number(request.nextUrl.searchParams.get("limit")) || 20)
  );

  try {
    const supabase = getSupabaseAdmin();
    const inspected = readOrderHistorySession(request);
    const access = resolveHistoryAccess({
      session: inspected?.session ?? null,
      queryPhone: phoneParam,
      strict: STRICT_CUSTOMER_AUTH,
    });
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status });
    }

    const { data, error } = await supabase
      .from("orders")
      .select(
        "id, order_number, status, total, created_at, payment_method, store_id, " +
          "order_items(product_id, product_name, quantity, item_total, modifiers, unit_price)"
      )
      // Phone variants cover legacy "0…" rows. loyalty_id covers an order
      // whose stored phone drifted from the signed-in number. Pending
      // rows are included — hiding them while a bank debit is still
      // confirming is what made a paid order look like it vanished.
      .or(historyOrFilter(access.phones, access.loyaltyId))
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      // NOT {orders: []}: a 200 with an empty list is indistinguishable from
      // "this customer has never ordered", and the app polls every 5s, so one
      // transient DB error replaced a real list with "No orders yet". A 5xx
      // lets every client keep what it last showed.
      console.error("orders history query error:", error);
      return NextResponse.json({ error: "Could not load order history" }, { status: 500 });
    }

    // Resolve store_id → outlet name once for the whole batch. The
    // orders table just stores the raw store_id; the Orders tab in
    // the pickup app needs to render "Conezion" / "Putrajaya" /
    // etc. next to each order so the customer can tell where they
    // ordered from without tapping in.
    type OrderRow = {
      id: string;
      order_number: string;
      status: string;
      total: number;
      created_at: string;
      payment_method: string | null;
      store_id: string | null;
      order_items: unknown;
    };
    const rows = (data ?? []) as unknown as OrderRow[];
    const storeIds = Array.from(
      new Set(rows.map((o) => o.store_id).filter((id): id is string => !!id)),
    );
    const storeNameById = new Map<string, string>();
    if (storeIds.length > 0) {
      const { data: outlets } = await supabase
        .from("outlet_settings")
        .select("store_id, name")
        .in("store_id", storeIds);
      for (const row of (outlets ?? []) as Array<{ store_id: string | null; name: string | null }>) {
        if (row?.store_id && row?.name) {
          storeNameById.set(row.store_id, row.name);
        }
      }
    }
    const orders = rows.map((o) => ({
      ...o,
      store_name: o.store_id ? (storeNameById.get(o.store_id) ?? null) : null,
    }));

    let sessionToken: string | undefined;
    if (access.refresh && inspected) {
      const next = signCustomerSession({
        memberId: inspected.session.sub || null,
        phone: canonicalPhone(inspected.session.phone),
      });
      if (next) sessionToken = next;
    }

    return NextResponse.json(sessionToken ? { orders, sessionToken } : { orders });
  } catch (err) {
    console.error("orders history route error:", err);
    return NextResponse.json({ error: "Could not load order history" }, { status: 500 });
  }
}
