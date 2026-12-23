// POST /api/finance/stripe-settlements/sync
// Fetch exact Stripe fees/refunds for completed pickup PaymentIntents in a MYT
// date range and cache them. Page loads read the cache only.

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { parsePeriodQuery } from "@/lib/finance/stripe-settlements";
import { syncStripeFees } from "@/lib/finance/stripe-fee-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  if (!["OWNER", "ADMIN"].includes(auth.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: { from?: string; to?: string; force?: boolean } = {};
  try {
    body = (await req.json()) as { from?: string; to?: string; force?: boolean };
  } catch {
    body = {};
  }

  const parsed = parsePeriodQuery(body.from ?? null, body.to ?? null);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const result = await syncStripeFees({
      from: parsed.period.from,
      to: parsed.period.to,
      force: Boolean(body.force),
    });
    if (!result.stripeConfigured) {
      return NextResponse.json(
        {
          ...result,
          error: "STRIPE_SECRET_KEY is not set on Celsius Office. Gross amounts still show; fees stay unsynced until the key is added.",
        },
        { status: 503 },
      );
    }
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const status = /not applied/i.test(message) ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
