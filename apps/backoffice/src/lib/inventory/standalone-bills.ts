// Creating and reporting on bills that have no purchase order: payment
// requests and staff claims. The data model and the old-vs-new helpers are in
// packages/db/src/bills.ts; this file adds what only the back office needs.

import { prisma } from "@/lib/prisma";
import { moveStockByPackages } from "@/lib/stock";
import { supersedePlaceholders } from "@/lib/inventory/supersede-placeholders";
import type { InvoiceFlag } from "@/lib/inventory/flag-detector";
import {
  STANDALONE_BILL_WHERE,
  billLineRows,
  billOrderType,
  nextBillRef,
  nextPlaceholderNumber,
  withNumberRetry,
  type BillLineInput,
  type ExpenseCategory,
  type Prisma,
  type ResolvedReceiptPackage,
} from "@celsius/db";

type Tx = Prisma.TransactionClient;

export type NewStandaloneBill = {
  outlet: { id: string; code: string };
  supplierId: string | null;
  /** REQUEST = finance pays the vendor; CLAIM = finance pays a staff member back. */
  flow: "REQUEST" | "CLAIM";
  /** DRAFT waits for a manager's approval; PENDING is payable straight away. */
  status: "DRAFT" | "PENDING";
  expenseCategory: ExpenseCategory;
  amount: number;
  items: BillLineInput[];
  claimedById: string | null;
  createdById: string;
  /** The supplier's own number, or null to mint a GRNI placeholder. */
  invoiceNumber: string | null;
  vendor: { name: string | null; bankName: string | null; accountNumber: string | null; accountName: string | null };
  photos: string[];
  issueDate: Date;
  dueDate: Date | null;
  notes: string | null;
  aiExtracted?: Prisma.InputJsonValue;
  flags: InvoiceFlag[];
  /** Packages resolved by guardReceiptPackages, one per item. Set = the goods came in with the bill. */
  received: ResolvedReceiptPackage[] | null;
  supersede: boolean;
};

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

/** Bill, lines, delivery and stock: all saved together or not at all. */
export async function createStandaloneBill(input: NewStandaloneBill) {
  return withNumberRetry(() =>
    prisma.$transaction(
      async (tx) => {
        // Carry the resolved package onto the bill line too: it is what the
        // price history and later receipts fall back to.
        const items = input.items.map((i, idx) => ({
          ...i,
          productPackageId: input.received?.[idx]?.productPackageId ?? i.productPackageId ?? null,
        }));
        const invoice = await tx.invoice.create({
          data: {
            billRef: await nextBillRef(tx, input.outlet.code),
            invoiceNumber: input.invoiceNumber ?? (await nextPlaceholderNumber(tx, input.outlet.code)),
            outletId: input.outlet.id,
            supplierId: input.supplierId,
            amount: input.amount,
            status: input.status,
            paymentType: input.flow === "REQUEST" ? "SUPPLIER" : "STAFF_CLAIM",
            expenseCategory: input.expenseCategory,
            claimedById: input.flow === "REQUEST" ? null : input.claimedById,
            createdById: input.createdById,
            vendorName: input.vendor.name,
            vendorBankName: input.vendor.bankName,
            vendorBankAccountNumber: input.vendor.accountNumber,
            vendorBankAccountName: input.vendor.accountName,
            photos: input.photos,
            issueDate: input.issueDate,
            dueDate: input.dueDate,
            deliveryDate: input.received ? input.issueDate : null,
            notes: input.notes,
            ...(input.aiExtracted !== undefined ? { aiExtracted: input.aiExtracted } : {}),
            ...(input.flags.length ? { flags: input.flags as unknown as Prisma.InputJsonValue } : {}),
            lines: { create: await billLineRows(tx, items) },
          },
          select: { id: true, billRef: true, invoiceNumber: true, issueDate: true },
        });

        // The bill for goods already received: retire the GRNI placeholder(s)
        // it replaces, or the goods are counted twice (drafts wait for approval).
        const superseded = input.supersede && input.status === "PENDING"
          ? await supersedePlaceholders(tx, {
              id: invoice.id,
              invoiceNumber: invoice.invoiceNumber,
              supplierId: input.supplierId,
              outletId: input.outlet.id,
              amount: input.amount,
              issueDate: invoice.issueDate,
            })
          : [];

        const receiving = input.received
          ? await receiveAgainstBill(tx, {
              invoiceId: invoice.id,
              outletId: input.outlet.id,
              supplierId: input.supplierId,
              receivedById: input.createdById,
              photos: input.photos,
              notes: input.notes ? `Pay & Claim: ${input.notes}` : "Pay & Claim",
              items,
              resolved: input.received,
            })
          : null;

        return { invoice, receiving, superseded };
      },
      { timeout: 20_000 },
    ),
  );
}

const reportSelect = {
  id: true,
  billRef: true,
  invoiceNumber: true,
  amount: true,
  status: true,
  paymentType: true,
  expenseCategory: true,
  notes: true,
  paidAt: true,
  issueDate: true,
  deliveryDate: true,
  createdAt: true,
  outletId: true,
  supplierId: true,
  outlet: { select: { name: true } },
  supplier: { select: { id: true, name: true } },
  lines: {
    select: {
      productId: true,
      productPackageId: true,
      quantity: true,
      unitPrice: true,
      amount: true,
      product: { select: { id: true, name: true, sku: true } },
    },
    orderBy: { lineNo: "asc" },
  },
  receivings: {
    include: {
      items: { include: { product: { select: { id: true, name: true, sku: true } } } },
      receivedBy: { select: { name: true } },
    },
  },
} satisfies Prisma.InvoiceSelect;

type ReportBill = Prisma.InvoiceGetPayload<{ select: typeof reportSelect }>;

/** Present one standalone bill in the shape the purchase reports read orders in. */
export function billAsPurchase(b: ReportBill) {
  return {
    id: b.id,
    orderNumber: b.billRef ?? b.invoiceNumber,
    orderType: billOrderType(b),
    status: "COMPLETED" as const,
    expenseCategory: b.expenseCategory,
    outletId: b.outletId,
    outlet: b.outlet,
    supplierId: b.supplierId,
    supplier: b.supplier,
    totalAmount: b.amount,
    deliveryCharge: 0,
    // Order rows for these carried the purchase date here.
    deliveryDate: b.deliveryDate ?? b.issueDate,
    createdAt: b.createdAt,
    notes: b.notes,
    items: b.lines.flatMap((l) =>
      l.productId && l.product
        ? [{
            productId: l.productId,
            productPackageId: l.productPackageId,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
            totalPrice: l.amount,
            product: l.product,
          }]
        : [],
    ),
    receivings: b.receivings,
    invoices: [{ invoiceNumber: b.invoiceNumber, amount: b.amount, status: b.status, paidAt: b.paidAt }],
  };
}

/** Approved standalone bills recorded in a period, to add beside the orders in purchase reports. */
export async function loadBillsAsPurchases(where: {
  createdAt: Prisma.DateTimeFilter;
  outletId?: string;
  supplierId?: string;
}) {
  const bills = await prisma.invoice.findMany({
    where: { ...STANDALONE_BILL_WHERE, status: { not: "DRAFT" }, ...where },
    select: reportSelect,
    orderBy: { createdAt: "asc" },
  });
  return bills.map(billAsPurchase);
}
