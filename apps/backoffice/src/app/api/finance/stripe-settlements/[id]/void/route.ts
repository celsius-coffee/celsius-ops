// POST /api/finance/stripe-settlements/[id]/void
// Void a mistaken PAID/PENDING settlement so it no longer counts as already paid.

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isMissingRelationError } from "@/lib/finance/stripe-settlements";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  if (!["OWNER", "ADMIN"].includes(auth.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  if (!id) return NextResponse.json({ error: "Missing settlement id" }, { status: 400 });

  try {
    const existing = await prisma.stripeOutletSettlement.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (existing.status === "VOID") {
      return NextResponse.json({ error: "Settlement is already void" }, { status: 400 });
    }
    const row = await prisma.stripeOutletSettlement.update({
      where: { id },
      data: { status: "VOID" },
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
