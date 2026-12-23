// PATCH /api/finance/stripe-settlements/entities
// Update legal name / registration / Maybank account for one outlet entity.

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  digitsOnlyAccount,
  isMissingRelationError,
  isStripeStoreId,
} from "@/lib/finance/stripe-settlements";

export const dynamic = "force-dynamic";

export async function PATCH(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;
  if (!["OWNER", "ADMIN"].includes(auth.user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const storeId = String(body.storeId ?? "");
  if (!isStripeStoreId(storeId)) {
    return NextResponse.json({ error: "Unknown storeId" }, { status: 400 });
  }

  const legalName = body.legalName == null ? undefined : String(body.legalName).trim();
  const registrationNo = body.registrationNo == null ? undefined : String(body.registrationNo).trim();
  const maybankAccount = body.maybankAccount == null ? undefined : digitsOnlyAccount(String(body.maybankAccount));
  if (legalName !== undefined && !legalName) {
    return NextResponse.json({ error: "legalName cannot be empty" }, { status: 400 });
  }
  if (maybankAccount !== undefined && maybankAccount.length < 8) {
    return NextResponse.json({ error: "maybankAccount looks too short" }, { status: 400 });
  }

  try {
    const row = await prisma.stripeOutletEntity.update({
      where: { storeId },
      data: {
        ...(legalName !== undefined ? { legalName } : {}),
        ...(registrationNo !== undefined ? { registrationNo } : {}),
        ...(maybankAccount !== undefined ? { maybankAccount } : {}),
        updatedBy: auth.user.id,
      },
    });
    return NextResponse.json({ entity: row });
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
