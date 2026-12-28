import { NextResponse, NextRequest } from "next/server";
import { moveStock } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const body = await req.json();
  const { status } = body;

  // Outlet scope: a non-admin may only act on a transfer they're an endpoint
  // of (source or destination outlet). Without this, any staffer could
  // complete any transfer by id and inject stock into an arbitrary outlet
  // (the stock move below).
  // Only known statuses. An arbitrary string was accepted straight into the
  // column before.
  const ALLOWED_STATUS = ["PENDING", "COMPLETED", "CANCELLED"];
  if (!ALLOWED_STATUS.includes(status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const existing = await prisma.stockTransfer.findUnique({
    where: { id },
    select: { fromOutletId: true, toOutletId: true, status: true },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isAdmin = session.role === "OWNER" || session.role === "ADMIN";
  if (
    !isAdmin &&
    session.outletId !== existing.fromOutletId &&
    session.outletId !== existing.toOutletId
  ) {
    return NextResponse.json({ error: "Transfer not in your outlet" }, { status: 403 });
  }

  // Idempotency: completing adds stock to the destination. Without this guard
  // a repeated PATCH{status:"COMPLETED"} re-ran the stock move every call,
  // inflating destination stock arbitrarily. A transfer already in its target
  // status is a no-op, not a re-run.
  if (existing.status === status) {
    return NextResponse.json({ error: `Transfer is already ${status}` }, { status: 409 });
  }
  // Cancelling gave the stock back, so a cancelled transfer can't be revived either.
  if (existing.status === "COMPLETED" || existing.status === "CANCELLED") {
    return NextResponse.json(
      { error: `This transfer is already ${existing.status.toLowerCase()} and can't be changed` },
      { status: 409 },
    );
  }

  const transfer = await prisma.$transaction(
    async (tx) => {
      // Only one of two simultaneous taps gets through.
      const claimed = await tx.stockTransfer.updateMany({
        where: { id, status: existing.status },
        data: { status, ...(status === "COMPLETED" ? { completedAt: new Date() } : {}) },
      });
      if (claimed.count === 0) return null;

      const updated = await tx.stockTransfer.findUniqueOrThrow({
        where: { id },
        include: { items: { include: { productPackage: true } } },
      });

      // Base UOM through each line's factor, mirroring the deduction made when
      // the transfer was created.
      const lines = updated.items.map((item) => ({
        productId: item.productId,
        quantity: Number(item.quantity) * Number(item.productPackage?.conversionFactor ?? 1),
      }));
      const source = { refType: "StockTransfer", refId: id, actorId: session.id };
      if (status === "COMPLETED") {
        await moveStock(tx, updated.toOutletId, lines, { ...source, reason: "TRANSFER_IN" });
      } else if (status === "CANCELLED" && ["PENDING", "APPROVED", "IN_TRANSIT"].includes(existing.status)) {
        // The sending outlet was already deducted, so it gets its stock back.
        await moveStock(tx, updated.fromOutletId, lines, { ...source, reason: "TRANSFER_RETURNED" });
      }
      return updated;
    },
    { timeout: 20_000 },
  );
  if (!transfer) {
    return NextResponse.json({ error: "This transfer was just changed by someone else" }, { status: 409 });
  }

  return NextResponse.json(transfer);
}
