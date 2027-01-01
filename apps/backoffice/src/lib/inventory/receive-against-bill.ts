import { moveStockByPackages } from "@/lib/stock";
import type { BillLineInput, Prisma, ResolvedReceiptPackage } from "@celsius/db";

type Tx = Prisma.TransactionClient;

/** Record goods that came with a bill, and add them to stock, in the caller's transaction. */
export async function receiveAgainstBill(
  tx: Tx,
  input: {
    invoiceId: string;
    outletId: string;
    supplierId: string | null;
    receivedById: string;
    photos: string[];
    notes: string;
    items: BillLineInput[];
    resolved: ResolvedReceiptPackage[];
  },
): Promise<{ id: string }> {
  const lines = input.items.map((i, idx) => ({
    productId: i.productId,
    productPackageId: input.resolved[idx].productPackageId,
    quantity: i.quantity,
  }));
  const receiving = await tx.receiving.create({
    data: {
      invoiceId: input.invoiceId,
      outletId: input.outletId,
      supplierId: input.supplierId,
      receivedById: input.receivedById,
      status: "COMPLETE",
      notes: input.notes,
      invoicePhotos: input.photos,
      items: {
        create: lines.map((l) => ({
          productId: l.productId,
          productPackageId: l.productPackageId,
          orderedQty: l.quantity,
          receivedQty: l.quantity,
        })),
      },
    },
    select: { id: true },
  });
  await moveStockByPackages(tx, input.outletId, lines, {
    reason: "RECEIVED",
    refType: "Receiving",
    refId: receiving.id,
    actorId: input.receivedById,
  });
  return receiving;
}
