import { after, NextResponse, type NextRequest } from "next/server";
import { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { checkModuleAccess } from "@/lib/check-module-access";
import { deliveryState, loadDelivery } from "@/lib/count-delivery";
import { readDeliveryPaper } from "@/lib/read-delivery-paper";

// Room for the read that runs after a new photo is saved.
export const maxDuration = 60;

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

/** A new photo for a delivery whose first one couldn't be read. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await checkModuleAccess(req, "inventory:receivings");
  if (!guard.ok) return guard.response;
  const { session } = guard;
  const isAdmin = session.role === "OWNER" || session.role === "ADMIN";
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const photos: string[] = Array.isArray(body?.invoicePhotos) ? body.invoicePhotos.filter((p: unknown) => typeof p === "string" && p) : [];
  if (photos.length === 0) return NextResponse.json({ error: "Take a photo of the DO or invoice." }, { status: 400 });

  // Only while nothing was read or entered, so goods can't be changed this way.
  const { count } = await prisma.receiving.updateMany({
    where: {
      id, ...(isAdmin ? {} : { outletId: session.outletId ?? "" }),
      orderId: null, invoiceId: null, transferId: null, items: { none: {} }, paperRead: { path: ["status"], equals: "failed" },
    },
    data: { invoicePhotos: photos, paperRead: Prisma.DbNull },
  });
  if (count === 0) return NextResponse.json({ error: "The office already has this delivery. Nothing more for you to do." }, { status: 409 });
  after(() => readDeliveryPaper(id));
  return NextResponse.json({ id });
}
