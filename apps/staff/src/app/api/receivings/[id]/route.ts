import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkModuleAccess } from "@/lib/check-module-access";
import { deliveryState, loadDelivery } from "@/lib/count-delivery";

/** Where a delivery photo has got to, and what to count if it has an order. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await checkModuleAccess(req, "inventory:receivings");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const isAdmin = session.role === "OWNER" || session.role === "ADMIN";

  const d = await loadDelivery(prisma, (await params).id);
  if (!d || (!isAdmin && d.outletId !== session.outletId)) return NextResponse.json({ error: "Delivery not found." }, { status: 404 });
  return NextResponse.json(deliveryState(d, { id: session.id, isAdmin }));
}
