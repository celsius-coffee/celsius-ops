import { whatsAppContactLabel } from "@celsius/shared";
import { prisma } from "@/lib/prisma";
import { isCartTestThread } from "./test-mode";
import { readCartNeedsHuman } from "./handoff";
import { typedPhoneFor } from "./contact";
import { canonicalPhone, isCartWindowOpen } from "./window";

export async function listCartThreads(now = new Date()) {
  const threads = await prisma.cartBookingThread.findMany({
    orderBy: { updatedAt: "desc" },
    take: 200,
    include: {
      bookings: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });

  const out = [];
  for (const t of threads) {
    const tail = t.phone.slice(-9);
    const last = await prisma.whatsAppMessage.findFirst({
      where: { OR: [{ fromNumber: { endsWith: tail } }, { toNumber: { endsWith: tail } }] },
      orderBy: { timestamp: "desc" },
      select: { body: true, direction: true, timestamp: true, type: true },
    });
    out.push({
      phone: t.phone,
      contact: whatsAppContactLabel(t.phone, await typedPhoneFor(t.phone)),
      customerName: t.customerName,
      aiPaused: t.aiPaused,
      status: t.status,
      testMode: isCartTestThread(t),
      needsHuman: readCartNeedsHuman(t.collected),
      lastBody: last?.body ?? "",
      lastDirection: last?.direction === "inbound" ? "IN" : "OUT",
      lastAt: (last?.timestamp ?? t.updatedAt).toISOString(),
      windowOpen: await isCartWindowOpen(t.phone, now),
      bookingStatus: t.bookings[0]?.status ?? null,
    });
  }
  // Chats waiting for a person come first; the rest stay newest first.
  return out.sort((a, b) => Number(!!b.needsHuman) - Number(!!a.needsHuman));
}

export async function getCartThread(phoneRaw: string, now = new Date()) {
  const phone = canonicalPhone(phoneRaw);
  const thread = await prisma.cartBookingThread.findUnique({
    where: { phone },
    include: { bookings: { orderBy: { createdAt: "desc" }, take: 5 } },
  });
  if (!thread) return null;
  const tail = phone.slice(-9);
  const rows = await prisma.whatsAppMessage.findMany({
    where: { OR: [{ fromNumber: { endsWith: tail } }, { toNumber: { endsWith: tail } }] },
    orderBy: { timestamp: "asc" },
    take: 400,
  });
  const messages = rows
    .filter((m) => canonicalPhone(m.direction === "inbound" ? m.fromNumber : m.toNumber) === phone)
    .map((m) => ({
      id: m.id,
      direction: m.direction === "inbound" ? "IN" : "OUT",
      body: m.body ?? `[${m.type}]`,
      type: m.type,
      status: m.status,
      sentAt: m.timestamp.toISOString(),
      agent: !!(m.raw && typeof m.raw === "object" && (m.raw as { agent?: string }).agent),
    }));

  return {
    phone,
    contact: whatsAppContactLabel(phone, await typedPhoneFor(phone)),
    customerName: thread.customerName,
    aiPaused: thread.aiPaused,
    status: thread.status,
    testMode: isCartTestThread(thread),
    needsHuman: readCartNeedsHuman(thread.collected),
    collected: thread.collected,
    windowOpen: await isCartWindowOpen(phone, now),
    bookings: thread.bookings.map((b) => ({
      id: b.id,
      status: b.status,
      eventDate: b.eventDate,
      eventTime: b.eventTime,
      location: b.location,
      cups: b.cups,
      cupSize: b.cupSize,
      totalRm: b.totalRm ? Number(b.totalRm) : null,
      depositRm: Number(b.depositRm),
      checkoutUrl: b.checkoutUrl,
      paidAt: b.paidAt?.toISOString() ?? null,
      paymentType: b.paymentType,
      amountDueNowRm: b.amountDueNowRm ? Number(b.amountDueNowRm) : null,
      amountPaidRm: Number(b.amountPaidRm ?? 0),
      invoiceNumber: b.invoiceNumber,
      remainingBalanceRm:
        b.totalRm != null ? Math.max(0, Number(b.totalRm) - Number(b.amountPaidRm ?? 0)) : null,
    })),
    messages,
  };
}
