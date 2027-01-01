// The Buyer's reads (docs/agents/buyer/birth-kit.md § Data contract): purchase
// orders, their receivings and the supplier price history. Read only.
import type { PrismaClient } from "@prisma/client";
import { addDays, mytDay, mytStart } from "../core/time";
import { OUR_SIDE_GROUPS, type GroupMessage } from "./group-chat";
import { loadReadings } from "./read-chats";
import type { Delivery, ItemSpend, OpenOrder, PriceLine, ScoreOrder } from "./watch";

type Db = Pick<PrismaClient, "order" | "receiving" | "supplierProduct" | "supplierGroupMessage" | "supplierOutbox" | "appConfig">;
const DAY = 86_400_000;
const n = (v: unknown) => Number(v ?? 0);
const day = (d: Date | null | undefined) => (d ? mytDay(d) : null);

/** Senders who write in several suppliers' groups: our own people. */
export async function ourSenders(db: Pick<PrismaClient, "supplierGroupMessage">): Promise<Set<string>> {
  const pairs = await db.supplierGroupMessage.groupBy({ by: ["senderId", "supplierId"], where: { senderId: { not: null } } });
  const n = new Map<string, number>();
  for (const p of pairs) n.set(p.senderId!, (n.get(p.senderId!) ?? 0) + 1);
  return new Set([...n].filter(([, c]) => c >= OUR_SIDE_GROUPS).map(([id]) => id));
}

/** What was said in these suppliers' groups since `from`, oldest first. */
async function loadGroupChat(db: Db, supplierIds: string[], from: Date): Promise<Map<string, GroupMessage[]>> {
  const out = new Map<string, GroupMessage[]>();
  if (!supplierIds.length) return out;
  const [rows, ours] = await Promise.all([
    db.supplierGroupMessage.findMany({ where: { supplierId: { in: supplierIds }, sentAt: { gte: from } }, orderBy: { sentAt: "asc" } }),
    ourSenders(db),
  ]);
  for (const m of rows) {
    const text = [m.body, m.fileName].filter(Boolean).join(" ");
    if (!text) continue;
    out.set(m.supplierId, [...(out.get(m.supplierId) ?? []), { at: m.sentAt.toISOString(), ours: m.fromUs || (!!m.senderId && ours.has(m.senderId)), sender: m.sender, text }]);
  }
  return out;
}

/** A placeholder bill the system made itself proves nothing arrived. */
const realBill = (no: string) => !/^(GRNI-(?:[A-Z0-9]{2,6}-)?|INV-)\d{3,6}$/i.test(no);

/** Purchase orders still open whose delivery day is in the last 180 days. */
export async function loadOpenOrders(db: Db, now: Date): Promise<OpenOrder[]> {
  const rows = await db.order.findMany({
    where: {
      orderType: "PURCHASE_ORDER",
      status: { in: ["APPROVED", "SENT", "CONFIRMED", "AWAITING_DELIVERY"] },
      deliveryDate: { gte: new Date(now.getTime() - 180 * DAY), lt: now },
    },
    select: {
      id: true, orderNumber: true, status: true, totalAmount: true, deliveryDate: true, createdAt: true, sentAt: true, supplierId: true,
      invoices: { select: { invoiceNumber: true } },
      outlet: { select: { name: true } }, supplier: { select: { name: true, waGroupName: true } }, _count: { select: { receivings: true } },
    },
  });
  const [chat, sentAlready, readings] = await Promise.all([
    loadGroupChat(db, [...new Set(rows.filter((o) => o.supplier?.waGroupName).map((o) => o.supplierId!))], new Date(now.getTime() - 21 * DAY)),
    db.supplierOutbox.findMany({ where: { source: "buyer", status: { in: ["QUEUED", "SENDING", "SENT"] }, approvedAt: { gte: new Date(now.getTime() - 30 * DAY) } }, select: { orderIds: true } }),
    loadReadings(db),
  ]);
  const asked = new Set(sentAlready.flatMap((m) => m.orderIds));
  return rows.map((o) => ({
    supplierId: o.supplierId, createdAt: o.createdAt.toISOString(), sent: !!o.sentAt || o.status !== "APPROVED",
    billed: o.invoices.find((i) => realBill(i.invoiceNumber))?.invoiceNumber ?? null, asked: asked.has(o.id),
    group: o.supplier?.waGroupName ?? null, chat: chat.get(o.supplierId ?? "") ?? [],
    reading: readings.get(o.supplierId ?? "")?.orders.filter((r) => r.orderNumber === o.orderNumber).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null,
    contact: readings.get(o.supplierId ?? "")?.contact ?? null,
    id: o.id, orderNumber: o.orderNumber, outlet: o.outlet.name, supplier: o.supplier?.name ?? "No supplier", total: n(o.totalAmount),
    status: o.status, deliveryDate: day(o.deliveryDate), received: o._count.receivings > 0,
  }));
}

/** Every priced purchase order line since `from`, in time order, for the price watch. */
export async function loadPriceLines(db: Db, from: Date): Promise<PriceLine[]> {
  const rows = await db.order.findMany({
    where: { orderType: "PURCHASE_ORDER", supplierId: { not: null }, status: { notIn: ["DRAFT", "CANCELLED"] }, createdAt: { gte: from } },
    select: {
      orderNumber: true, createdAt: true, supplierId: true, supplier: { select: { name: true } },
      items: { select: { productId: true, productPackageId: true, unitPrice: true, product: { select: { name: true } }, productPackage: { select: { packageLabel: true } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  return rows.flatMap((o) => o.items.map((i) => ({
    supplierId: o.supplierId!, supplier: o.supplier?.name ?? "Supplier", orderNumber: o.orderNumber, at: o.createdAt.toISOString(),
    key: `${i.productId}:${i.productPackageId ?? ""}`, item: i.productPackage?.packageLabel ? `${i.product.name} (${i.productPackage.packageLabel})` : i.product.name,
    unitPrice: n(i.unitPrice),
  })));
}

/** Deliveries received against an order or a standalone bill since `from`, with each line's ordered quantity and price. */
export async function loadDeliveries(db: Db, from: Date): Promise<Delivery[]> {
  const rows = await db.receiving.findMany({
    where: { receivedAt: { gte: from }, OR: [{ orderId: { not: null } }, { invoiceId: { not: null } }] },
    select: {
      id: true, receivedAt: true, outlet: { select: { name: true } }, supplier: { select: { name: true } },
      order: { select: { orderNumber: true, supplier: { select: { name: true } }, items: { select: { productId: true, productPackageId: true, quantity: true, unitPrice: true } } } },
      invoice: { select: { billRef: true, lines: { select: { productId: true, productPackageId: true, quantity: true, unitPrice: true } } } },
      items: { select: { productId: true, productPackageId: true, orderedQty: true, receivedQty: true, discrepancyReason: true, product: { select: { name: true } } } },
    },
  });
  return rows.map((r) => ({
    receivingId: r.id, orderNumber: r.order?.orderNumber ?? r.invoice?.billRef ?? "", outlet: r.outlet.name, supplier: r.supplier?.name ?? r.order?.supplier?.name ?? "Supplier",
    receivedAt: r.receivedAt.toISOString(),
    lines: r.items.map((i) => {
      const ol = (r.order?.items ?? r.invoice?.lines ?? []).find((x) => x.productId === i.productId && (x.productPackageId ?? null) === (i.productPackageId ?? null));
      return { item: i.product.name, ordered: n(i.orderedQty ?? ol?.quantity), received: n(i.receivedQty), unitPrice: n(ol?.unitPrice), reason: i.discrepancyReason };
    }),
  }));
}

/** One month's ingredient orders (by delivery day, else the day sent), for the scorecard. `month` is "YYYY-MM". */
export async function loadMonthOrders(db: Db, month: string): Promise<ScoreOrder[]> {
  const start = mytStart(`${month}-01`);
  const [y, m] = month.split("-").map(Number);
  const end = mytStart(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`);
  const rows = await db.order.findMany({
    where: {
      orderType: "PURCHASE_ORDER", supplierId: { not: null }, status: { notIn: ["DRAFT", "PENDING_APPROVAL"] },
      OR: [{ deliveryDate: { gte: start, lt: end } }, { deliveryDate: null, sentAt: { gte: start, lt: end } }],
    },
    select: {
      status: true, deliveryDate: true, supplierId: true, supplier: { select: { name: true } },
      items: { select: { productId: true, productPackageId: true, quantity: true, unitPrice: true } },
      receivings: { select: { receivedAt: true, items: { select: { productId: true, productPackageId: true, receivedQty: true } } }, orderBy: { receivedAt: "asc" } },
    },
  });
  return rows.map((o) => ({
    supplierId: o.supplierId!, supplier: o.supplier?.name ?? "Supplier",
    expected: day(o.deliveryDate), firstReceived: day(o.receivings[0]?.receivedAt),
    closed: o.status === "CANCELLED" || (o.status === "COMPLETED" && !o.receivings.length),
    lines: o.items.map((l) => ({
      ordered: n(l.quantity), unitPrice: n(l.unitPrice),
      received: o.receivings.flatMap((r) => r.items).filter((i) => i.productId === l.productId && (i.productPackageId ?? null) === (l.productPackageId ?? null)).reduce((a, i) => a + n(i.receivedQty), 0),
    })),
  }));
}

/** What each item cost over the last 90 days, from which suppliers, and how many other active suppliers list it. */
export async function loadItemSpend(db: Db, now: Date): Promise<ItemSpend[]> {
  const since = mytStart(addDays(mytDay(now), -90));
  const orders = await db.order.findMany({
    where: { orderType: "PURCHASE_ORDER", supplierId: { not: null }, status: { notIn: ["DRAFT", "PENDING_APPROVAL", "CANCELLED"] }, createdAt: { gte: since } },
    select: { supplierId: true, supplier: { select: { name: true, supplierCode: true } }, items: { select: { productId: true, totalPrice: true, product: { select: { name: true } } } } },
  });
  const by = new Map<string, ItemSpend>();
  for (const o of orders) {
    if (o.supplier?.supplierCode === "ADHOC") continue;
    for (const l of o.items) {
      const it = by.get(l.productId) ?? { productId: l.productId, item: l.product.name, spend: 0, suppliers: [], listedElsewhere: 0 };
      it.spend += n(l.totalPrice);
      if (!it.suppliers.some((s) => s.id === o.supplierId)) it.suppliers.push({ id: o.supplierId!, name: o.supplier?.name ?? "Supplier" });
      by.set(l.productId, it);
    }
  }
  const listed = await db.supplierProduct.findMany({
    where: { productId: { in: [...by.keys()] }, isActive: true, supplier: { status: "ACTIVE" } },
    select: { productId: true, supplierId: true },
  });
  for (const it of by.values()) {
    const bought = new Set(it.suppliers.map((s) => s.id));
    it.listedElsewhere = new Set(listed.filter((l) => l.productId === it.productId && !bought.has(l.supplierId)).map((l) => l.supplierId)).size;
  }
  return [...by.values()];
}
