import { NextRequest, NextResponse } from "next/server";
import { billLineRows, billReference, nextBillRef, nextPlaceholderNumber, withNumberRetry } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { guardOrderLinePrices } from "@/lib/po-price-guard";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 50), 200);

  try {
    const invoices = await prisma.invoice.findMany({
      where: {
        paymentType: "STAFF_CLAIM",
        claimedById: session.id,
      },
      orderBy: { issueDate: "desc" },
      take: limit,
      select: {
        id: true,
        invoiceNumber: true,
        amount: true,
        status: true,
        issueDate: true,
        photos: true,
        notes: true,
        paidAt: true,
        supplier: { select: { name: true } },
        billRef: true,
        order: { select: { orderNumber: true } },
      },
    });

    const claims = invoices.map((i) => ({
      id: i.id,
      invoiceNumber: i.invoiceNumber,
      orderNumber: billReference(i),
      amount: Number(i.amount),
      status: i.status,
      supplierName: i.supplier?.name ?? null,
      issueDate: i.issueDate.toISOString(),
      paidAt: i.paidAt?.toISOString() ?? null,
      photos: i.photos,
      notes: i.notes,
    }));

    return NextResponse.json({ claims });
  } catch (err) {
    console.error("[claims GET]", err);
    const message = err instanceof Error ? err.message : "Failed to list claims";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      outletId,
      supplierId,
      supplierName,
      claimedById,
      amount,
      purchaseDate,
      photos,
      notes,
      items,
      flow = "CLAIM",
      vendorName,
    } = body as {
      outletId: string;
      supplierId?: string;
      supplierName?: string;
      claimedById: string;
      amount: number;
      purchaseDate: string;
      photos: string[];
      notes?: string;
      items?: { productId: string; productPackageId?: string | null; quantity: number; unitPrice: number }[];
      // Flow split — REQUEST = finance pays a one-off vendor directly
      // (staff submits the request, doesn't front the money). CLAIM is
      // the original "I paid, reimburse me" flow.
      flow?: "CLAIM" | "REQUEST";
      vendorName?: string;
      overridePriceGuard?: boolean;
    };

    const requestFlow: "CLAIM" | "REQUEST" = flow === "REQUEST" ? "REQUEST" : "CLAIM";

    if (!outletId || !amount || !photos?.length) {
      return NextResponse.json(
        { error: "Missing required fields: outletId, amount, photos" },
        { status: 400 },
      );
    }
    if (requestFlow === "CLAIM" && !claimedById) {
      return NextResponse.json(
        { error: "claimedById required for claim flow" },
        { status: 400 },
      );
    }
    if (requestFlow === "REQUEST" && !vendorName?.trim()) {
      return NextResponse.json(
        { error: "vendorName required for payment request flow" },
        { status: 400 },
      );
    }

    // Payment Request gate — managers only. Reimbursement claims stay
    // open to all staff with `inventory:pay-and-claim`; vendor payment
    // requests commit finance to pay a third-party, so trust bar is
    // higher. Owner/admin/manager can submit REQUEST flow.
    const isManager =
      session.role === "OWNER" || session.role === "ADMIN" || session.role === "MANAGER";
    if (requestFlow === "REQUEST" && !isManager) {
      return NextResponse.json(
        {
          error:
            "Payment requests require manager role. Ask your outlet manager to submit it.",
        },
        { status: 403 },
      );
    }

    // Amount must be a positive number — a negative or non-numeric amount
    // was accepted before (the `!amount` check only caught 0/empty), and it
    // flows into the reimbursement/payable figures downstream.
    const claimAmount = Number(amount);
    if (!Number.isFinite(claimAmount) || claimAmount <= 0) {
      return NextResponse.json(
        { error: "amount must be a positive number" },
        { status: 400 },
      );
    }

    // Itemised claims book PO-style lines, so they get the same price↔package
    // guard as a PO (400 PRICE_PACKAGE_MISMATCH; body.overridePriceGuard to
    // demote to a warning). A claim line at the wrong pack's price feeds the
    // same 12-month price history the guard itself reads from.
    if (items?.length) {
      const priceGuard = await guardOrderLinePrices(items, {
        override: body.overridePriceGuard === true,
      });
      if (!priceGuard.ok) return priceGuard.response;
    }

    // A non-manager can only file a reimbursement for THEMSELVES at THEIR OWN
    // outlet — the client-supplied claimedById/outletId are otherwise trusted,
    // so a staffer could attribute a reimbursement to anyone at any outlet.
    // Managers may submit on behalf of their team, so their values stand.
    const effectiveClaimedById = isManager ? claimedById : session.id;
    const effectiveOutletId = isManager ? outletId : session.outletId || outletId;

    // Get outlet for code
    const outlet = await prisma.outlet.findUnique({
      where: { id: effectiveOutletId },
      select: { code: true },
    });

    if (!outlet) {
      return NextResponse.json({ error: "Outlet not found" }, { status: 404 });
    }

    // Resolve supplier — if supplierId provided use it, otherwise try to find by name
    let resolvedSupplierId = supplierId || null;

    if (!resolvedSupplierId && supplierName) {
      const existing = await prisma.supplier.findFirst({
        where: {
          name: { contains: supplierName, mode: "insensitive" },
          status: "ACTIVE",
        },
        select: { id: true },
      });
      if (existing) resolvedSupplierId = existing.id;
    }

    // If still no supplier, use the Ad-hoc Purchase supplier
    if (!resolvedSupplierId) {
      const adhoc = await prisma.supplier.findFirst({
        where: { supplierCode: "ADHOC" },
        select: { id: true },
      });
      if (adhoc) resolvedSupplierId = adhoc.id;
    }

    // Build notes with supplier name if it wasn't matched
    const fullNotes = [
      supplierName && !supplierId ? `Supplier: ${supplierName}` : null,
      notes,
    ]
      .filter(Boolean)
      .join(" | ") || null;

    // The claim is a bill with its own lines. It waits as a DRAFT until a
    // manager approves it in the back office.
    const bill = await withNumberRetry(() =>
      prisma.$transaction(async (tx) =>
        tx.invoice.create({
          data: {
            billRef: await nextBillRef(tx, outlet.code),
            invoiceNumber: await nextPlaceholderNumber(tx, outlet.code),
            outletId: effectiveOutletId,
            supplierId: resolvedSupplierId,
            amount: claimAmount,
            status: "DRAFT",
            paymentType: requestFlow === "REQUEST" ? "SUPPLIER" : "STAFF_CLAIM",
            // REQUEST flow doesn't have a claimant (no one to reimburse).
            claimedById: requestFlow === "CLAIM" ? effectiveClaimedById : null,
            createdById: session.id,
            issueDate: new Date(purchaseDate),
            photos,
            notes: fullNotes,
            ...(requestFlow === "REQUEST" && vendorName ? { vendorName: vendorName.trim() } : {}),
            lines: { create: await billLineRows(tx, items) },
          },
          select: { id: true, billRef: true, invoiceNumber: true },
        }),
      ),
    );

    // `order` is kept because the installed staff apps show its number. There
    // is no Order row behind it: the id is the bill's.
    return NextResponse.json({
      order: { id: bill.id, orderNumber: bill.billRef },
      invoice: { id: bill.id, invoiceNumber: bill.invoiceNumber },
    });
  } catch (err) {
    console.error("[claims POST]", err);
    const message = err instanceof Error ? err.message : "Failed to create claim";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
