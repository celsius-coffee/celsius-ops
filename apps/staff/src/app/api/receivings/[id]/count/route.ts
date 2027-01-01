import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkModuleAccess } from "@/lib/check-module-access";
import { logActivity } from "@/lib/activity-log";
import { saveCount, type Count } from "@/lib/count-delivery";

/** Staff counted a delivery the system matched to an order. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await checkModuleAccess(req, "inventory:receivings");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const isAdmin = session.role === "OWNER" || session.role === "ADMIN";
  const { id } = await params;

  const body = await req.json().catch(() => null);
  const counts: Count[] = (Array.isArray(body?.items) ? body.items : []).map((i: { id?: unknown; quantity?: unknown; expiryDate?: unknown }) => ({
    id: String(i?.id ?? ""),
    quantity: typeof i?.quantity === "number" ? i.quantity : NaN,
    expiryDate: typeof i?.expiryDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(i.expiryDate) ? i.expiryDate : null,
  }));
  if (counts.length === 0 || counts.some((c) => !Number.isFinite(c.quantity) || c.quantity < 0)) {
    return NextResponse.json({ error: "Every item needs a count of 0 or more." }, { status: 400 });
  }

  const row = await prisma.receiving.findUnique({ where: { id }, select: { outletId: true } });
  if (!row || (!isAdmin && row.outletId !== session.outletId)) return NextResponse.json({ error: "Delivery not found." }, { status: 404 });

  try {
    const refused = await prisma.$transaction((tx) => saveCount(tx, id, counts, { id: session.id, isAdmin }), { timeout: 20_000 });
    if (refused) return NextResponse.json({ error: refused }, { status: 409 });
  } catch (err) {
    console.error("[staff receivings] count failed:", err);
    return NextResponse.json({ error: "Couldn't save the count. Nothing was changed, try again." }, { status: 500 });
  }
  await logActivity({ userId: session.id, action: "receive", module: "receivings", targetId: id, details: `Counted ${counts.length} items against the order` });
  return NextResponse.json({ ok: true });
}
