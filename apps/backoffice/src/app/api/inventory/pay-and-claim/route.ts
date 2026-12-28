import { NextResponse, NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserFromHeaders } from "@/lib/auth";
import { guardReceiptPackages } from "@/lib/inventory/receipt-guard";
import { guardOrderLinePrices } from "@/lib/inventory/po-price-guard";
import { assertNoDuplicateInvoice } from "@/lib/inventory/invoice-dedupe";
import { billAsClaim, claimBillSelect } from "@/lib/inventory/claim-list";
import { createStandaloneBill } from "@/lib/inventory/standalone-bills";
import type { InvoiceFlag } from "@/lib/inventory/flag-detector";
import { STANDALONE_BILL_WHERE, isUniqueViolation, type Prisma, type ResolvedReceiptPackage } from "@celsius/db";

export async function GET(req: NextRequest) {
  const caller = await getUserFromHeaders(req.headers);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const tab = req.nextUrl.searchParams.get("tab") || "pending";
  const search = req.nextUrl.searchParams.get("search") || "";

  const outlet = req.nextUrl.searchParams.get("outlet") || "";

  // Staff claims and payment requests live in two places: new ones are bills
  // that stand alone, older ones still sit behind an Order row. Same list.
  const billWhere: Prisma.InvoiceWhereInput = { ...STANDALONE_BILL_WHERE };
  const where: Prisma.OrderWhereInput = { orderType: { in: ["PAY_AND_CLAIM", "PAYMENT_REQUEST"] } };

  if (tab === "draft") {
    where.status = "DRAFT";
    billWhere.status = "DRAFT";
  } else if (tab === "pending") {
    where.status = { not: "DRAFT" };
    where.invoices = { some: { status: { in: ["PENDING", "OVERDUE"] } } };
    billWhere.status = { in: ["PENDING", "OVERDUE"] };
  } else if (tab === "reimbursed") {
    where.status = { not: "DRAFT" };
    where.invoices = { every: { status: "PAID" } };
    billWhere.status = "PAID";
  }

  if (outlet) {
    where.outletId = outlet;
    billWhere.outletId = outlet;
  }

  if (search) {
    billWhere.OR = [
      { billRef: { contains: search, mode: "insensitive" } },
      { supplier: { name: { contains: search, mode: "insensitive" } } },
      { outlet: { name: { contains: search, mode: "insensitive" } } },
      { claimedBy: { name: { contains: search, mode: "insensitive" } } },
    ];
    where.OR = [
      { orderNumber: { contains: search, mode: "insensitive" } },
      { supplier: { name: { contains: search, mode: "insensitive" } } },
      { outlet: { name: { contains: search, mode: "insensitive" } } },
      { claimedBy: { name: { contains: search, mode: "insensitive" } } },
    ];
  }

  const orders = await prisma.order.findMany({
    where,
    take: 200,
    select: {
      id: true,
      orderNumber: true,
      orderType: true,
      expenseCategory: true,
      status: true,
      totalAmount: true,
      notes: true,
      createdAt: true,
      outletId: true,
      outlet: { select: { id: true, name: true, code: true } },
      supplier: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
      claimedById: true,
      claimedBy: { select: { id: true, name: true, bankName: true, bankAccountNumber: true, bankAccountName: true } },
      items: {
        select: {
          id: true,
          productId: true,
          quantity: true,
          unitPrice: true,
          totalPrice: true,
          product: { select: { name: true, sku: true, baseUom: true } },
          productPackage: { select: { packageLabel: true } },
        },
      },
      invoices: {
        select: {
          id: true, invoiceNumber: true, amount: true, status: true, photos: true,
          vendorName: true, vendorBankName: true, vendorBankAccountNumber: true, vendorBankAccountName: true,
          claimBatchId: true,
          claimBatch: { select: { id: true, batchNumber: true, status: true } },
        },
        take: 1,
      },
    },
    orderBy: { createdAt: "desc" },
  });

  const bills = await prisma.invoice.findMany({
    where: billWhere,
    take: 200,
    select: claimBillSelect,
    orderBy: { createdAt: "desc" },
  });

  const mapped = orders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    orderType: o.orderType,
    // Flow = REQUEST (finance pays vendor) vs CLAIM (reimburse staff) — derived from orderType
    flow: o.orderType === "PAYMENT_REQUEST" ? "REQUEST" : "CLAIM",
    expenseCategory: o.expenseCategory,
    outlet: o.outlet.name,
    outletId: o.outletId,
    outletCode: o.outlet.code,
    supplierId: o.supplier?.id ?? null,
    supplier: o.supplier?.name ?? "Unknown",
    claimedById: o.claimedById,
    claimedBy: o.claimedBy?.name ?? null,
    claimedByBank: o.claimedBy ? {
      bankName: o.claimedBy.bankName ?? null,
      bankAccountNumber: o.claimedBy.bankAccountNumber ?? null,
      bankAccountName: o.claimedBy.bankAccountName ?? null,
    } : null,
    createdBy: o.createdBy.name,
    totalAmount: Number(o.totalAmount),
    notes: o.notes,
    createdAt: o.createdAt.toISOString(),
    items: o.items.map((i) => ({
      id: i.id,
      productId: i.productId,
      product: i.product.name,
      sku: i.product.sku,
      uom: i.productPackage?.packageLabel ?? i.product.baseUom,
      quantity: Number(i.quantity),
      unitPrice: Number(i.unitPrice),
      totalPrice: Number(i.totalPrice),
    })),
    status: o.status,
    invoice: o.invoices[0]
      ? {
          id: o.invoices[0].id,
          invoiceNumber: o.invoices[0].invoiceNumber,
          amount: Number(o.invoices[0].amount),
          status: o.invoices[0].status,
          photoCount: o.invoices[0].photos.length,
          photos: o.invoices[0].photos,
          claimBatchId: o.invoices[0].claimBatchId,
          claimBatch: o.invoices[0].claimBatch,
          vendorName: o.invoices[0].vendorName ?? null,
          vendorBank: o.invoices[0].vendorBankName ? {
            bankName: o.invoices[0].vendorBankName,
            accountNumber: o.invoices[0].vendorBankAccountNumber ?? null,
            accountName: o.invoices[0].vendorBankAccountName ?? null,
          } : null,
        }
      : null,
  }));

  const rows = [...bills.map(billAsClaim), ...mapped]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200);

  return NextResponse.json(rows);
}

export async function POST(req: NextRequest) {
  const body = await req.json();
  const {
    outletId, claimedById, items, notes, photos, purchaseDate, dueDate,
    draft, quickUpload, aiExtracted, invoiceNumber: bodyInvoiceNumber,
    // New fields for asset/maintenance/other expense requests:
    expenseCategory,          // "INGREDIENT" (default) | "ASSET" | "MAINTENANCE" | "OTHER"
    flow,                     // "CLAIM" (default) | "REQUEST" — REQUEST = finance pays one-off vendor
    vendorName,               // free-text one-off vendor (no Supplier record)
    vendorBankName,
    vendorBankAccountNumber,
    vendorBankAccountName,
  } = body;
  let { supplierId } = body;
  const { amount: bodyAmount } = body;

  const isDraft = draft === true;
  const isQuickUpload = quickUpload === true;
  const category: "INGREDIENT" | "ASSET" | "MAINTENANCE" | "OTHER" = expenseCategory || "INGREDIENT";
  const isIngredient = category === "INGREDIENT";
  const requestFlow: "CLAIM" | "REQUEST" = flow === "REQUEST" ? "REQUEST" : "CLAIM";

  // Auto-assign ad-hoc supplier for ingredient pay & claim if none provided.
  // For non-ingredient (asset/maintenance/other) we leave supplier null and
  // rely on one-off vendor fields instead.
  if (!supplierId && isIngredient) {
    const adhoc = await prisma.supplier.findFirst({ where: { supplierCode: "ADHOC" } });
    if (adhoc) supplierId = adhoc.id;
  }

  // Non-ingredient expenses (asset/maintenance/other) don't need items/supplier —
  // they're a single amount + description + optional vendor details.
  const requiresItems = isIngredient;

  // For non-draft non-quick-upload: require supplier + staff + items (ingredient)
  // or outletId + amount + either claimant (CLAIM) or vendor info (REQUEST) for others.
  if (!isDraft && !isQuickUpload) {
    if (requiresItems) {
      if (!outletId || !supplierId || !claimedById || !items?.length) {
        return NextResponse.json(
          { error: "outletId, supplierId, claimedById, and items are required" },
          { status: 400 },
        );
      }
    } else {
      if (!outletId || !bodyAmount) {
        return NextResponse.json(
          { error: "outletId and amount are required for asset/maintenance/other requests" },
          { status: 400 },
        );
      }
      if (requestFlow === "CLAIM" && !claimedById) {
        return NextResponse.json({ error: "claimedById required for claim flow" }, { status: 400 });
      }
      if (requestFlow === "REQUEST" && !vendorName) {
        return NextResponse.json({ error: "vendorName required for payment request flow" }, { status: 400 });
      }
    }
  }

  // For draft or quick upload: at minimum need outletId
  if ((isDraft || isQuickUpload) && !outletId) {
    return NextResponse.json({ error: "outletId is required" }, { status: 400 });
  }

  const caller = await getUserFromHeaders(req.headers);
  if (!caller) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
  const outletRecord = await prisma.outlet.findUniqueOrThrow({ where: { id: outletId }, select: { id: true, code: true } });

  const itemsTotal = items?.length
    ? items.reduce(
        (sum: number, i: { quantity: number; unitPrice: number }) => sum + i.quantity * i.unitPrice,
        0,
      )
    : 0;
  // Use explicit amount if provided (from quick upload full form), else use items total
  const totalAmount = (bodyAmount && Number(bodyAmount) > 0) ? Number(bodyAmount) : itemsTotal;

  // Price↔package guard on every itemised line, draft or not — these lines feed
  // the same 12-month price history the guard reads from, and a claim line at
  // the wrong pack's price is as corrupting as a PO line. 400
  // PRICE_PACKAGE_MISMATCH; body.overridePriceGuard demotes it to a warning.
  const priceWarnings: string[] = [];
  if (items?.length) {
    const priceGuard = await guardOrderLinePrices(items, { override: body.overridePriceGuard === true });
    if (!priceGuard.ok) return priceGuard.response;
    priceWarnings.push(...priceGuard.warnings);
  }

  // Duplicate-invoice guard for the bill created below. A
  // re-keyed number (409 DUPLICATE_INVOICE unless body.overrideDuplicate) is
  // refused; a same-supplier same-amount match inside the window is advisory
  // and lands on the new invoice as a DUPLICATE_SUSPECT flag.
  const dedupe = await assertNoDuplicateInvoice(
    {
      supplierId: supplierId || null,
      invoiceNumber: bodyInvoiceNumber?.trim() || null,
      amount: totalAmount,
      issueDate: purchaseDate ? new Date(purchaseDate) : null,
    },
    { override: body.overrideDuplicate === true },
  );
  if (!dedupe.ok) return dedupe.response;
  const dedupeFlags: InvoiceFlag[] = dedupe.match
    ? [{
        code: "DUPLICATE_SUSPECT",
        message: `Matches ${dedupe.match.invoiceNumber} (${dedupe.match.status}, RM ${dedupe.match.amount.toFixed(2)}, ${dedupe.match.issueDate}) — ${dedupe.match.reason.replace(/_/g, " ")}. Check before paying.`,
        detectedAt: new Date().toISOString(),
        meta: { match: dedupe.match, source: "pay-and-claim", overridden: body.overrideDuplicate === true },
      }]
    : [];

  // Quick upload books goods for any itemised bill with a supplier; the full
  // form only for ingredients. A draft books nothing until it is approved.
  const booksGoods = !isDraft && !!items?.length && !!supplierId && (isQuickUpload || isIngredient);

  // Guard before the transaction: the receipt books stock, and an unresolved
  // package books it at factor 1. There is no PO to fall back on, so the
  // receiver's choice (or a product with a single package) is the only
  // evidence there is.
  let received: ResolvedReceiptPackage[] | null = null;
  if (booksGoods) {
    const guard = await guardReceiptPackages(items);
    if (!guard.ok) return guard.response;
    received = guard.resolved;
  }

  const result = await createStandaloneBill({
    outlet: outletRecord,
    supplierId: supplierId || null,
    flow: requestFlow,
    status: isDraft ? "DRAFT" : "PENDING",
    expenseCategory: category,
    amount: totalAmount,
    items: items ?? [],
    claimedById: claimedById || caller.id,
    createdById: caller.id,
    invoiceNumber: bodyInvoiceNumber?.trim() || null,
    vendor: {
      name: vendorName || null,
      bankName: vendorBankName || null,
      accountNumber: vendorBankAccountNumber || null,
      accountName: vendorBankAccountName || null,
    },
    photos: photos || [],
    issueDate: purchaseDate ? new Date(purchaseDate) : new Date(),
    dueDate: dueDate ? new Date(dueDate) : null,
    notes: notes || null,
    aiExtracted: (isDraft || isQuickUpload) && aiExtracted ? aiExtracted : undefined,
    flags: dedupeFlags,
    received,
    supersede: isQuickUpload,
  });

  return NextResponse.json(
    {
      // `order` is kept for callers that show the reference. There is no Order
      // row behind it any more: the id is the bill's.
      order: { id: result.invoice.id, orderNumber: result.invoice.billRef },
      receiving: result.receiving,
      invoice: { id: result.invoice.id, invoiceNumber: result.invoice.invoiceNumber },
      ...(result.superseded.length ? { supersededPlaceholders: result.superseded } : {}),
      ...(priceWarnings.length ? { warnings: priceWarnings } : {}),
    },
    { status: 201 },
  );
  } catch (err) {
    if (isUniqueViolation(err)) {
      return NextResponse.json({ error: "That invoice number is already recorded for this supplier." }, { status: 409 });
    }
    console.error("Pay & Claim POST error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
