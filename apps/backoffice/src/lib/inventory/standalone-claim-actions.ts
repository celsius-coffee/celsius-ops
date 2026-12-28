// Reject, save and approve for a request or claim that stands alone (no Order
// row). Same rules as the order-backed ones in pay-and-claim/[id]/route.ts.

import { NextResponse } from "next/server";
import { billLineRows, isUniqueViolation, type BillLineInput, type Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import type { InvoiceFlag } from "@/lib/inventory/flag-detector";
import { mergeFlags } from "@/lib/inventory/flag-detector";
import { assertNoDuplicateInvoice } from "@/lib/inventory/invoice-dedupe";
import { isPayerRole, moneyHasMoved } from "@/lib/inventory/payment-guards";
import { guardOrderLinePrices } from "@/lib/inventory/po-price-guard";
import { guardReceiptPackages } from "@/lib/inventory/receipt-guard";
import { receiveAgainstBill } from "@/lib/inventory/standalone-bills";

type Caller = { id: string; role: string };

export type ClaimActionBody = {
  action?: string;
  supplierId?: string;
  amount?: number;
  notes?: string;
  claimedById?: string;
  purchaseDate?: string;
  invoiceNumber?: string;
  items?: BillLineInput[];
  overridePriceGuard?: boolean;
  overrideDuplicate?: boolean;
};

const refuse = (status: number, error: string, code?: string) =>
  NextResponse.json({ error, ...(code ? { code } : {}) }, { status });

const sumLines = (lines: BillLineInput[]) =>
  lines.reduce((sum, i) => sum + Number(i.quantity) * Number(i.unitPrice), 0);

/** Thrown inside a transaction when another request got to the bill first. */
class BillChanged extends Error {}

/**
 * Lock the bill and check it is still a draft. Two managers approving at once
 * would otherwise both add the goods to stock.
 */
async function lockDraft(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM "Invoice" WHERE id = ${id} FOR UPDATE`;
  const fresh = await tx.invoice.findUnique({ where: { id }, select: { status: true } });
  if (fresh?.status !== "DRAFT") throw new BillChanged();
}

export async function actOnStandaloneClaim(id: string, body: ClaimActionBody, caller: Caller): Promise<NextResponse> {
  const bill = await prisma.invoice.findFirst({
    where: { id, orderId: null, billRef: { not: null } },
    include: { _count: { select: { receivings: true } } },
  });
  if (!bill) return refuse(404, "Claim not found");

  const items = Array.isArray(body.items) && body.items.length > 0 ? body.items : undefined;
  const isRequest = bill.paymentType !== "STAFF_CLAIM";
  const isDraft = bill.status === "DRAFT";
  const alreadyApproved = () => refuse(409, "This claim has already been approved.", "ALREADY_APPROVED");

  try {
    if (body.action === "reject") {
      if (!isPayerRole(caller.role)) return refuse(403, "Only a manager, admin or owner can reject a claim.");
      // A paid bill is a ledger record, not a request.
      if (moneyHasMoved(bill.status)) {
        return refuse(409, `Invoice ${bill.invoiceNumber} on this claim is ${bill.status}. A paid claim cannot be rejected or deleted.`, "INVOICE_PAID");
      }
      if (bill.claimBatchId) {
        return refuse(409, "This claim is in a payment batch. Take it out of the batch first.", "IN_BATCH");
      }
      if (bill._count.receivings > 0) {
        return refuse(409, "The goods on this claim are already in stock, so it cannot be rejected.", "GOODS_RECEIVED");
      }
      // Its lines go with it. Conditional, so a payment recorded meanwhile wins.
      const gone = await prisma.invoice.deleteMany({
        where: { id, status: bill.status, claimBatchId: null, receivings: { none: {} } },
      });
      if (gone.count === 0) throw new BillChanged();
      return NextResponse.json({ success: true, action: "rejected" });
    }

    if (body.action !== "save" && body.action !== "approve") return refuse(400, "Invalid action");
    const approving = body.action === "approve";

    if (approving && !isPayerRole(caller.role)) {
      return refuse(403, "Only a manager, admin or owner can approve a claim.");
    }
    // Once approved, stock and the amount payable follow from these fields.
    if (!isDraft) return alreadyApproved();

    const claimedById = isRequest ? null : body.claimedById || bill.claimedById;
    if (approving && claimedById && claimedById === caller.id) {
      return refuse(403, "You cannot approve your own claim. Ask another manager.", "SELF_APPROVAL");
    }

    const isIngredient = bill.expenseCategory === "INGREDIENT";
    if (approving && isIngredient && !items) {
      return refuse(400, "Items are required for ingredient approval");
    }

    const warnings: string[] = [];
    if (items) {
      const priceGuard = await guardOrderLinePrices(items, { override: body.overridePriceGuard === true });
      if (!priceGuard.ok) return priceGuard.response;
      warnings.push(...priceGuard.warnings);
    }

    // Approving an ingredient claim books its goods into stock.
    const booksGoods = approving && isIngredient && !!items;
    const packages = booksGoods ? await guardReceiptPackages(items) : null;
    if (packages && !packages.ok) return packages.response;
    const resolved = packages?.ok ? packages.resolved : null;

    const supplierId = body.supplierId || bill.supplierId;
    const invoiceNumber = body.invoiceNumber?.trim() || bill.invoiceNumber;
    // Lines decide the amount; a bare amount counts only when there are none.
    const amount = items
      ? sumLines(items)
      : typeof body.amount === "number" && body.amount > 0
        ? body.amount
        : Number(bill.amount);
    const issueDate = body.purchaseDate ? new Date(body.purchaseDate) : bill.issueDate;

    const dedupeFlags: InvoiceFlag[] = [];
    if (approving) {
      const dedupe = await assertNoDuplicateInvoice(
        { supplierId, invoiceNumber, amount, issueDate, excludeInvoiceId: id },
        { override: body.overrideDuplicate === true },
      );
      if (!dedupe.ok) return dedupe.response;
      if (dedupe.match) {
        dedupeFlags.push({
          code: "DUPLICATE_SUSPECT",
          message: `Matches ${dedupe.match.invoiceNumber} (${dedupe.match.status}, RM ${dedupe.match.amount.toFixed(2)}, ${dedupe.match.issueDate}) — ${dedupe.match.reason.replace(/_/g, " ")}. Check before paying.`,
          detectedAt: new Date().toISOString(),
          meta: { match: dedupe.match, source: "pay-and-claim-approve" },
        });
      }
    }

    await prisma.$transaction(
      async (tx) => {
        await lockDraft(tx, id);

        const lines = items?.map((i, idx) => ({
          ...i,
          productPackageId: resolved?.[idx]?.productPackageId ?? i.productPackageId ?? null,
        }));
        if (lines) await tx.invoiceLine.deleteMany({ where: { invoiceId: id } });

        await tx.invoice.update({
          where: { id },
          data: {
            ...(approving ? { status: "PENDING" as const } : {}),
            supplierId,
            claimedById,
            invoiceNumber,
            amount,
            issueDate,
            ...(body.notes !== undefined ? { notes: body.notes || null } : {}),
            ...(resolved ? { deliveryDate: issueDate } : {}),
            ...(dedupeFlags.length
              ? { flags: mergeFlags(bill.flags, dedupeFlags) as unknown as Prisma.InputJsonValue }
              : {}),
            ...(lines ? { lines: { create: await billLineRows(tx, lines) } } : {}),
          },
        });

        if (lines && resolved) {
          await receiveAgainstBill(tx, {
            invoiceId: id,
            outletId: bill.outletId,
            supplierId,
            receivedById: caller.id,
            photos: bill.photos,
            notes: body.notes ? `Pay & Claim approved: ${body.notes}` : "Pay & Claim approved",
            items: lines,
            resolved,
          });
        }
      },
      { timeout: 20_000 },
    );

    return NextResponse.json({
      success: true,
      action: approving ? "approved" : "saved",
      ...(warnings.length ? { warnings } : {}),
    });
  } catch (err) {
    if (err instanceof BillChanged) return refuse(409, "Someone else has just changed this claim. Refresh and look again.", "ALREADY_APPROVED");
    if (isUniqueViolation(err)) return refuse(409, "That invoice number is already recorded for this supplier.");
    throw err;
  }
}
