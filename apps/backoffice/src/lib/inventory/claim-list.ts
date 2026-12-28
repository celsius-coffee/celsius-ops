// Standalone bills in the row shape the Payment requests page reads. Older
// requests and claims sit behind an Order row and are mapped in the route.

import { billOrderType, type Prisma } from "@celsius/db";

export const claimBillSelect = {
  id: true,
  billRef: true,
  invoiceNumber: true,
  amount: true,
  status: true,
  paymentType: true,
  expenseCategory: true,
  notes: true,
  aiExtracted: true,
  photos: true,
  createdAt: true,
  issueDate: true,
  outletId: true,
  outlet: { select: { name: true, code: true } },
  supplier: { select: { id: true, name: true } },
  createdBy: { select: { name: true } },
  claimedById: true,
  claimedBy: { select: { id: true, name: true, bankName: true, bankAccountNumber: true, bankAccountName: true } },
  vendorName: true,
  vendorBankName: true,
  vendorBankAccountNumber: true,
  vendorBankAccountName: true,
  claimBatchId: true,
  claimBatch: { select: { id: true, batchNumber: true, status: true } },
  lines: {
    select: {
      id: true,
      productId: true,
      productPackageId: true,
      description: true,
      quantity: true,
      unitPrice: true,
      amount: true,
      product: { select: { name: true, sku: true, baseUom: true } },
      productPackage: { select: { packageLabel: true } },
    },
    orderBy: { lineNo: "asc" },
  },
} satisfies Prisma.InvoiceSelect;

export function billAsClaim(b: Prisma.InvoiceGetPayload<{ select: typeof claimBillSelect }>) {
  const isRequest = billOrderType(b) === "PAYMENT_REQUEST";
  return {
    id: b.id,
    orderNumber: b.billRef ?? b.invoiceNumber,
    orderType: isRequest ? ("PAYMENT_REQUEST" as const) : ("PAY_AND_CLAIM" as const),
    flow: isRequest ? "REQUEST" : "CLAIM",
    expenseCategory: b.expenseCategory,
    outlet: b.outlet.name,
    outletId: b.outletId,
    outletCode: b.outlet.code,
    supplierId: b.supplier?.id ?? null,
    supplier: b.supplier?.name ?? "Unknown",
    claimedById: b.claimedById,
    claimedBy: b.claimedBy?.name ?? null,
    claimedByBank: b.claimedBy
      ? {
          bankName: b.claimedBy.bankName ?? null,
          bankAccountNumber: b.claimedBy.bankAccountNumber ?? null,
          bankAccountName: b.claimedBy.bankAccountName ?? null,
        }
      : null,
    createdBy: b.createdBy?.name ?? "Unknown",
    totalAmount: Number(b.amount),
    // The page reads the receipt reader's findings out of notes as JSON.
    notes: b.aiExtracted ? JSON.stringify({ userNotes: b.notes, aiExtracted: b.aiExtracted }) : b.notes,
    createdAt: b.createdAt.toISOString(),
    purchaseDate: b.issueDate.toISOString().slice(0, 10),
    items: b.lines.map((l) => ({
      id: l.id,
      productId: l.productId ?? "",
      productPackageId: l.productPackageId,
      product: l.product?.name ?? l.description,
      sku: l.product?.sku ?? "",
      uom: l.productPackage?.packageLabel ?? l.product?.baseUom ?? "",
      quantity: Number(l.quantity),
      unitPrice: Number(l.unitPrice),
      totalPrice: Number(l.amount),
    })),
    // Approved stays approved whatever is paid later; `invoice.status` says the rest.
    status: b.status === "DRAFT" ? ("DRAFT" as const) : ("COMPLETED" as const),
    invoice: {
      id: b.id,
      invoiceNumber: b.invoiceNumber,
      amount: Number(b.amount),
      status: b.status,
      photoCount: b.photos.length,
      photos: b.photos,
      claimBatchId: b.claimBatchId,
      claimBatch: b.claimBatch,
      vendorName: b.vendorName ?? null,
      vendorBank: b.vendorBankName
        ? {
            bankName: b.vendorBankName,
            accountNumber: b.vendorBankAccountNumber ?? null,
            accountName: b.vendorBankAccountName ?? null,
          }
        : null,
    },
  };
}
