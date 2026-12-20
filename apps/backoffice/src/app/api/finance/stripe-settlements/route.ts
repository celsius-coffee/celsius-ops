// GET  /api/finance/stripe-settlements?from=YYYY-MM-DD&to=YYYY-MM-DD
//      Per-outlet Stripe gross / fee / refund / net / paid / remaining for a MYT window.
// POST /api/finance/stripe-settlements
//      Record an HQ → Tamarind or Conezion transfer as PAID.

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { mytDayEnd, mytDayStart } from "@/lib/inventory/myt-date";
import {
  buildSettlementReport,
  loadOutletEntities,
  loadSettlementHistory,
} from "@/lib/finance/stripe-settlements-data";
import {
  isMissingRelationError,
  parsePeriodQuery,
  validateRecordSettlement,
} from "@/lib/finance/stripe-settlements";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function guard(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return { error: auth.error };
  if (!["OWNER", "ADMIN"].includes(auth.user.role)) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { user: auth.user };
}

export async function GET(req: NextRequest) {
  const g = await guard(req);
  if (g.error) return g.error;

  const url = new URL(req.url);
  const parsed = parsePeriodQuery(url.searchParams.get("from"), url.searchParams.get("to"));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const [report, history] = await Promise.all([
      buildSettlementReport(parsed.period.from, parsed.period.to),
      loadSettlementHistory(),
    ]);
    return NextResponse.json({
      from: parsed.period.from,
      to: parsed.period.to,
      ...report,
      history,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const g = await guard(req);
  if (g.error) return g.error;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const validated = validateRecordSettlement({
    storeId: String(body.storeId ?? ""),
    periodStart: String(body.periodStart ?? ""),
    periodEnd: String(body.periodEnd ?? ""),
    netAmountRm: Number(body.netAmountRm),
    bankReference: body.bankReference == null ? null : String(body.bankReference),
    paidToAccount: body.paidToAccount == null ? null : String(body.paidToAccount),
    notes: body.notes == null ? null : String(body.notes),
    paidAt: body.paidAt == null ? null : String(body.paidAt),
  });
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 });

  const entities = await loadOutletEntities();
  const entity = entities[validated.value.storeId];
  const paidAt = validated.value.paidAt ? new Date(validated.value.paidAt) : new Date();
  if (Number.isNaN(paidAt.getTime())) {
    return NextResponse.json({ error: "paidAt must be a valid date" }, { status: 400 });
  }

  try {
    const row = await prisma.stripeOutletSettlement.create({
      data: {
        storeId: validated.value.storeId,
        periodStart: mytDayStart(validated.value.periodStart),
        periodEnd: mytDayEnd(validated.value.periodEnd),
        orderCount: Number(body.orderCount) || 0,
        grossAmountRm: Number(body.grossAmountRm) || 0,
        stripeFeesRm: Number(body.stripeFeesRm) || 0,
        refundsRm: Number(body.refundsRm) || 0,
        netAmountRm: validated.value.netAmountRm,
        status: "PAID",
        paidAt,
        bankReference: validated.value.bankReference?.trim() || null,
        paidToAccount: validated.value.paidToAccount?.trim() || entity.maybankAccount,
        notes: validated.value.notes?.trim() || null,
        createdBy: g.user.id,
        paidBy: g.user.id,
      },
    });
    return NextResponse.json({ settlement: { id: row.id, status: row.status } });
  } catch (err) {
    if (isMissingRelationError(err)) {
      return NextResponse.json(
        { error: "Stripe settlement tables are not applied yet. Apply the SQL migration first." },
        { status: 503 },
      );
    }
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
