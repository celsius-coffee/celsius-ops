import { NextResponse, NextRequest, after } from "next/server";
import {
  isDeliveryOrder, isWaitingForCount, isWaitingForInvoice, moveStock, nextPlaceholderNumber, openPaperLines, PAPER_NOTE, paperUse, parseDeliveryPaper, poLineFor,
  reconcilePoReceipts, resolveReceiptPackages, usualDeposit, withNumberRetry,
  type PaperRead,
} from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/auth";
import { checkModuleAccess } from "@/lib/check-module-access";
import { logActivity } from "@/lib/activity-log";
import { aiPrefillInvoice } from "@/lib/ai-prefill";
import { readDeliveryPaper } from "@/lib/read-delivery-paper";

// Room for the invoice read that runs after the count is saved (45 s limit).
export const maxDuration = 60;

type ReceivedItem = { productId: string; productPackageId?: string; orderedQty?: number; receivedQty: number; expiryDate?: string; discrepancyReason?: string };

/** The same person sending the same count within this time is a repeat, not a second delivery. */
const REPEAT_MS = 5 * 60_000;

/** Thrown inside the save to undo it and tell the person why. */
class Refused extends Error {
  constructor(readonly status: number, message: string, readonly details?: string[]) {
    super(message);
  }
}
const refuse = (status: number, message: string, details?: string[]) => new Refused(status, message, details);

export async function GET(req: NextRequest) {
  const session = await getSession();
  // This route sits behind no middleware auth gate (middleware exempts
  // /api/*), so the session check IS the boundary. Without it, an
  // unauthenticated GET fell through to `where = {}` and returned every
  // outlet's receiving history (suppliers, quantities, receiver names).
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get("limit")) || 50, 200);
  const offset = Number(searchParams.get("offset")) || 0;

  // Managers/owner/admin may target any outlet via ?outletId; everyone else
  // is pinned to their own assigned outlet regardless of the query param.
  const isManager = ["OWNER", "ADMIN", "MANAGER"].includes(session.role);
  const requestedOutletId = searchParams.get("outletId");
  const outletId = isManager
    ? requestedOutletId || session.outletId || null
    : session.outletId || null;

  // A non-manager with no assigned outlet sees nothing (never all outlets).
  const where = outletId
    ? { outletId }
    : isManager
      ? {}
      : { outletId: "__none__" };

  const [receivings, total] = await Promise.all([
    prisma.receiving.findMany({
      where,
      select: {
        id: true,
        orderId: true,
        status: true,
        notes: true,
        paperRead: true,
        receivedAt: true,
        order: { select: { orderNumber: true, clientRequestId: true, approvedById: true } },
        invoice: { select: { billRef: true } },
        outlet: { select: { name: true } },
        supplier: { select: { name: true } },
        receivedBy: { select: { name: true } },
        items: {
          select: {
            id: true,
            orderedQty: true,
            receivedQty: true,
            expiryDate: true,
            discrepancyReason: true,
            product: { select: { name: true, sku: true } },
            productPackage: { select: { packageLabel: true } },
          },
        },
      },
      orderBy: { receivedAt: "desc" },
      take: limit,
      skip: offset,
    }),
    prisma.receiving.count({ where }),
  ]);

  // Photos are kept inline, so count them in the database instead of loading them.
  const photoCounts = receivings.length
    ? await prisma.$queryRaw<{ id: string; n: number }[]>`
        SELECT id, cardinality("invoicePhotos")::int AS n FROM "Receiving" WHERE id = ANY(${receivings.map((r) => r.id)})`
    : [];
  const photosOf = new Map(photoCounts.map((p) => [p.id, p.n]));
  const mapped = receivings.map((r) => {
    const read = r.paperRead as unknown as PaperRead | null;
    const photoCount = photosOf.get(r.id) ?? 0;
    return {
      id: r.id,
      orderId: r.orderId,
      orderNumber: (isDeliveryOrder(r.order?.clientRequestId) ? null : r.order?.orderNumber) ?? r.invoice?.billRef ?? "No order",
      outlet: r.outlet.name,
      supplier: r.supplier?.name ?? read?.supplierName ?? null,
      // The system found its order; staff can still say what really came.
      toCount: isWaitingForCount(r) && (r.order?.approvedById !== session.id || session.role === "OWNER" || session.role === "ADMIN"),
      // Where the photo has got to.
      paper: r.orderId || r.items.length || (!read && photoCount === 0) ? null : !read ? "reading" : read.status === "failed" ? "unread" : null,
      linesForOffice: openPaperLines(read),
      receivedBy: r.receivedBy.name,
      receivedAt: r.receivedAt.toISOString(),
      status: r.status,
      notes: r.notes,
      photoCount,
      items: r.items.map((i) => ({
        id: i.id,
        product: i.product.name,
        sku: i.product.sku,
        package: i.productPackage?.packageLabel ?? "",
        orderedQty: i.orderedQty ? Number(i.orderedQty) : null,
        receivedQty: Number(i.receivedQty),
        expiryDate: i.expiryDate?.toISOString().split("T")[0] ?? null,
        discrepancyReason: i.discrepancyReason,
      })),
    };
  });

  return NextResponse.json({ data: mapped, total, limit, offset });
}

export async function POST(req: NextRequest) {
  // DB-backed RBAC (revocation-safe), mirroring the sibling PO routes
  // (apps/staff/src/app/api/orders/route.ts). Recording a receiving
  // requires the `inventory:receivings` module key, not just any logged-in
  // session. The outlet-ownership check below still applies on top.
  const guard = await checkModuleAccess(req, "inventory:receivings");
  if (!guard.ok) return guard.response;
  const session = guard.session;

  const body = await req.json();
  const { orderId, notes, status, invoicePhotos } = body;
  const items: ReceivedItem[] = Array.isArray(body.items) ? body.items : [];
  const paper = parseDeliveryPaper(body.paper);
  if (items.some((i) => !i?.productId || !Number.isFinite(Number(i.receivedQty)) || Number(i.receivedQty) < 0)) {
    return NextResponse.json({ error: "Every item needs a count of 0 or more." }, { status: 400 });
  }
  const photos: string[] = Array.isArray(invoicePhotos) ? invoicePhotos.filter((p) => typeof p === "string" && p) : [];
  // The photo is enough: the system reads it, links the lines to items and
  // finds the order (owner, 1 Jan 2027). The manager app still sends the order
  // and the count together.
  if (items.length === 0 && (orderId || photos.length === 0)) {
    return NextResponse.json({ error: orderId ? "Count at least one item." : "Take a photo of the DO or invoice." }, { status: 400 });
  }
  const isAdmin = session.role === "OWNER" || session.role === "ADMIN";

  // The delivery, its stock, the PO and the bill are saved together or not at
  // all. The PO row is locked first, so a double tap waits for the first save
  // and is then told the order is already received, instead of adding the
  // goods twice.
  const save = () =>
    prisma.$transaction(
      async (tx) => {
        if (orderId) await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
        const order = orderId
          ? await tx.order.findUnique({
              where: { id: orderId },
              select: {
                status: true, approvedById: true, outletId: true, supplierId: true,
                items: { select: { productId: true, productPackageId: true, quantity: true, productPackage: { select: { conversionFactor: true } } } },
                receivings: { select: { createdAt: true, receivedById: true, items: { select: { productId: true, receivedQty: true } } } },
              },
            })
          : null;
        if (orderId && !order) throw refuse(404, "Order not found.");

        // With a PO, the outlet and supplier are the PO's, whatever was sent.
        const outletId: string = order?.outletId ?? body.outletId;
        const supplierId: string | null = order ? order.supplierId : body.supplierId || null;
        // Staff/managers may only record receivings for their own outlet.
        if (!isAdmin && outletId !== session.outletId) throw refuse(403, "Cannot record receiving for another outlet");

        if (order) {
          // The person who approved the order doesn't also count what arrived.
          // Owners and admins can, so a delivery is never stuck at the door.
          if (order.approvedById === session.id && !isAdmin) {
            throw refuse(403, "You approved this order, so someone else at the outlet needs to count the delivery.");
          }
          // Receivable from SENT onwards. Credit-term suppliers can deliver
          // before the invoice arrives, so no invoice is required here.
          if (!["SENT", "AWAITING_DELIVERY", "PARTIALLY_RECEIVED"].includes(order.status)) {
            throw refuse(
              400,
              order.status === "COMPLETED" ? "Order already fully received." :
              order.status === "CANCELLED" ? "Order was cancelled and cannot be received." :
              "PO must be Sent to the supplier before goods can be received. Ask procurement to send it first.",
            );
          }
          // A short delivery leaves the PO receivable, so the same count sent
          // again seconds later is caught here rather than by the status.
          const key = (list: { productId: string; receivedQty: unknown }[]) => list.map((i) => `${i.productId}:${Number(i.receivedQty)}`).sort().join("|");
          const again = order.receivings.some((r) => r.receivedById === session.id && Date.now() - r.createdAt.getTime() < REPEAT_MS && key(r.items) === key(items));
          if (again) throw refuse(409, "This delivery is already saved.");
        }

        if (!order && items.length === 0) {
          // The same photo sent again after a dropped connection.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('receive:' || ${session.id}::text, 0))`;
          const again = await tx.receiving.findFirst({
            where: { receivedById: session.id, outletId, createdAt: { gte: new Date(Date.now() - REPEAT_MS) }, invoicePhotos: { equals: photos } },
          });
          if (again) return { receiving: again, readInvoiceId: null, repeat: true };
        }

        // Resolve every line to a package BEFORE writing anything: goods are
        // counted in packages ("12 bottles") and stock is kept in base units.
        // Only a genuinely ambiguous line is refused.
        const productIds = [...new Set(items.map((i) => i.productId))];
        const packages = await tx.productPackage.findMany({
          where: { productId: { in: productIds } },
          select: { id: true, productId: true, packageLabel: true, conversionFactor: true },
        });
        const products = await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true } });
        const poPkgMap = new Map<string, string | null>();
        for (const oi of order?.items ?? []) if (!poPkgMap.has(oi.productId)) poPkgMap.set(oi.productId, oi.productPackageId);
        const resolution = resolveReceiptPackages(
          items.map((i) => ({ productId: i.productId, productPackageId: i.productPackageId ?? null })),
          {
            packages: packages.map((p) => ({ ...p, conversionFactor: Number(p.conversionFactor) })),
            poPackageByProduct: poPkgMap,
            productNames: new Map(products.map((p) => [p.id, p.name])),
          },
        );
        if (!resolution.ok) throw refuse(400, "Choose a package for every item before receiving.", resolution.errors.map((e) => e.message));

        const lines = items.map((i, idx) => {
          const { productPackageId, conversionFactor } = resolution.resolved[idx];
          // The app sends the original order; without it, use the PO line, in
          // the package that was counted.
          const poLine = order ? poLineFor(order.items, { productId: i.productId, productPackageId }) : null;
          const orderedQty = i.orderedQty ?? (poLine ? (Number(poLine.quantity) * Number(poLine.productPackage?.conversionFactor ?? 1)) / conversionFactor : null);
          return { ...i, productPackageId, conversionFactor, orderedQty, receivedQty: Number(i.receivedQty) };
        });
        const short = !!order && lines.some((l) => l.orderedQty !== null && l.receivedQty < l.orderedQty);

        const receiving = await tx.receiving.create({
          data: {
            orderId: orderId || null,
            outletId,
            supplierId,
            receivedById: session.id,
            status: short ? "PARTIAL" : status || "COMPLETE",
            notes: [paper ? PAPER_NOTE[paper] : null, notes || null].filter(Boolean).join(" ") || null,
            invoicePhotos: photos,
            items: {
              create: lines.map((l) => ({
                productId: l.productId,
                productPackageId: l.productPackageId,
                orderedQty: l.orderedQty,
                receivedQty: l.receivedQty,
                expiryDate: l.expiryDate ? new Date(l.expiryDate) : null,
                discrepancyReason: l.discrepancyReason || null,
              })),
            },
          },
        });
        await moveStock(tx, outletId, lines.map((l) => ({ productId: l.productId, quantity: l.receivedQty * l.conversionFactor })), {
          reason: "RECEIVED",
          refType: "Receiving",
          refId: receiving.id,
          actorId: session.id,
        });
        if (!order) return { receiving, readInvoiceId: null, repeat: false };

        // The PO follows what arrived. A short delivery stays open for the
        // balance; if the supplier won't send it, procurement closes the PO.
        const { total } = await reconcilePoReceipts(tx, orderId);

        // The bill still waiting for the supplier's invoice (GRNI) follows the
        // PO. A bill that already has its invoice is left to finance.
        const bill = await tx.invoice.findFirst({
          where: { orderId },
          orderBy: { createdAt: "desc" },
          select: { id: true, invoiceNumber: true, dueDate: true, status: true },
        });
        const deposit = await usualDeposit(tx, supplierId, total);
        let readInvoiceId: string | null = null;
        if (bill) {
          const waiting = isWaitingForInvoice(bill);
          const use = paperUse(paper, bill.invoiceNumber);
          await tx.invoice.update({
            where: { id: bill.id },
            data: { ...(use.attach && photos.length ? { photos: { push: photos } } : {}), ...(waiting ? { amount: total, depositAmount: deposit } : {}) },
          });
          if (waiting && use.read) readInvoiceId = bill.id;
        } else if (supplierId) {
          const outlet = await tx.outlet.findUnique({ where: { id: outletId }, select: { code: true } });
          const use = paperUse(paper, "INV-");
          const created = await tx.invoice.create({
            data: {
              invoiceNumber: await nextPlaceholderNumber(tx, outlet?.code ?? ""),
              orderId,
              outletId,
              supplierId,
              amount: total,
              depositAmount: deposit,
              status: "PENDING",
              photos: use.attach ? photos : [],
              notes: notes ? `From receiving: ${notes}` : null,
            },
          });
          if (use.read) readInvoiceId = created.id;
        }
        return { receiving, readInvoiceId, repeat: false };
      },
      { timeout: 20_000 },
    );

  let saved: Awaited<ReturnType<typeof save>>;
  try {
    saved = await withNumberRetry(save);
  } catch (err) {
    if (err instanceof Refused) return NextResponse.json({ error: err.message, ...(err.details ? { details: err.details } : {}) }, { status: err.status });
    console.error("[staff receivings] save failed:", err);
    return NextResponse.json({ error: "Couldn't record this delivery. Nothing was saved, try again." }, { status: 500 });
  }
  const { receiving, readInvoiceId, repeat } = saved;
  if (repeat) return NextResponse.json({ id: receiving.id });

  // Read the invoice's number, dates and amount off the photo, for procurement
  // to confirm. `after` keeps the function alive until the read finishes.
  if (readInvoiceId && photos.length > 0) after(() => aiPrefillInvoice(readInvoiceId, photos));

  const readPaper = !orderId && items.length === 0;
  if (readPaper) after(() => readDeliveryPaper(receiving.id));

  await logActivity({
    userId: session.id,
    action: "receive",
    module: "receivings",
    targetId: receiving.id,
    details: readPaper ? "Delivery photo" : `Received ${items.length} items${orderId ? ` for order` : " (no order)"}`,
  });

  // Without the photos, which the app has just sent.
  return NextResponse.json({ id: receiving.id }, { status: 201 });
}
