/**
 * Internal owner/admin test mode for the WhatsApp cart closing agent.
 *
 * ACTIVE OWNER/ADMIN phones normally route to ops-intake. Sending /test
 * (or /test-closing) opens a marked CartBookingThread so later messages,
 * including short greetings, follow the exact customer closing-agent path.
 * /ops (or /exit) closes that session and restores internal routing.
 *
 * State lives on the existing CartBookingThread row:
 *   collected.testMode === true and status !== "closed"
 * No schema change.
 */
import { prisma } from "@/lib/prisma";
import { samePhone } from "@/lib/ops-pulse/inbound";
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import { describeWhatsAppSendError, sendWhatsAppCloudText } from "@celsius/shared";
import { canonicalPhone } from "./window";

export const CART_TEST_ROLES = ["OWNER", "ADMIN"] as const;

export const TEST_MODE_ON_REPLY =
  "Test mode ON. Message as a customer now. Send /ops when done or /test to reset.";
export const TEST_MODE_OFF_REPLY = "Test mode OFF. Back to ops routing.";

export type CartTestCommand = "start" | "exit";

export type CartTestCollected = {
  testMode?: boolean;
  testStartedAt?: string;
  [key: string]: unknown;
};

export function parseCartTestCommand(text: string | null | undefined): CartTestCommand | null {
  const body = (text ?? "").trim().toLowerCase();
  if (body === "/test" || body === "/test-closing") return "start";
  if (body === "/ops" || body === "/exit") return "exit";
  return null;
}

export function readCartTestCollected(collected: unknown): CartTestCollected {
  if (!collected || typeof collected !== "object" || Array.isArray(collected)) return {};
  return collected as CartTestCollected;
}

export function isCartTestThread(thread: { status: string; collected: unknown } | null | undefined): boolean {
  if (!thread || thread.status === "closed") return false;
  return readCartTestCollected(thread.collected).testMode === true;
}

export function preserveCartTestFlags(previous: unknown, next: Record<string, unknown>): Record<string, unknown> {
  const prev = readCartTestCollected(previous);
  if (prev.testMode !== true) return next;
  return {
    ...next,
    testMode: true,
    ...(typeof prev.testStartedAt === "string" ? { testStartedAt: prev.testStartedAt } : {}),
  };
}

export function customerFacingCollected(collected: unknown): Record<string, unknown> {
  const raw = { ...readCartTestCollected(collected) };
  delete raw.testMode;
  delete raw.testStartedAt;
  return raw;
}

export async function findCartTestOperator(fromNumber: string): Promise<{
  id: string;
  name: string;
  phone: string | null;
  role: string;
} | null> {
  try {
    const users = await prisma.user.findMany({
      where: { role: { in: [...CART_TEST_ROLES] }, status: "ACTIVE", phone: { not: null } },
      select: { id: true, name: true, phone: true, role: true },
    });
    return users.find((u) => u.phone && samePhone(fromNumber, u.phone)) ?? null;
  } catch (err) {
    console.error("[cart-closing:test] operator lookup failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function isCartTestModeActive(fromNumber: string): Promise<boolean> {
  try {
    const phone = canonicalPhone(fromNumber);
    const thread = await prisma.cartBookingThread.findUnique({
      where: { phone },
      select: { status: true, collected: true },
    });
    return isCartTestThread(thread);
  } catch (err) {
    console.error("[cart-closing:test] thread lookup failed:", err instanceof Error ? err.message : err);
    return false;
  }
}

async function sendTestReply(opts: {
  to: string;
  from: string;
  text: string;
  replyToWaId?: string;
}) {
  const result = await sendWhatsAppCloudText(opts.to, opts.text, { replyToWaId: opts.replyToWaId });
  await recordOutboundMessage({
    waMessageId: result.messageId,
    fromNumber: opts.from,
    toNumber: opts.to,
    type: "text",
    body: opts.text,
    status: result.ok ? "sent" : "failed",
    raw: {
      agent: "cart-closing-test",
      error: result.ok ? undefined : describeWhatsAppSendError(result),
    },
  });
  if (!result.ok) {
    console.error("[cart-closing:test] send failed:", describeWhatsAppSendError(result));
  }
}

export async function startCartTestMode(opts: {
  fromNumber: string;
  toNumber: string;
  waMessageId?: string;
}): Promise<void> {
  const phone = canonicalPhone(opts.fromNumber);
  const now = new Date();

  await prisma.cartBookingThread.upsert({
    where: { phone },
    create: {
      phone,
      customerName: "TEST",
      aiPaused: false,
      lastInboundAt: now,
      collected: { testMode: true, testStartedAt: now.toISOString() },
      status: "open",
    },
    update: {
      customerName: "TEST",
      aiPaused: false,
      lastInboundAt: now,
      collected: { testMode: true, testStartedAt: now.toISOString() },
      status: "open",
    },
  });

  await prisma.cartBooking.updateMany({
    where: { phone, status: { in: ["quoted", "awaiting_deposit", "awaiting_full_payment"] } },
    data: { status: "cancelled" },
  });

  await sendTestReply({
    to: phone,
    from: opts.toNumber,
    text: TEST_MODE_ON_REPLY,
    replyToWaId: opts.waMessageId,
  });

  // Stamp after the confirmation so the closing agent history starts with the
  // tester's first customer-style message, not /test or the ON reply.
  const startedAt = new Date().toISOString();
  await prisma.cartBookingThread.update({
    where: { phone },
    data: { collected: { testMode: true, testStartedAt: startedAt } },
  });
}

export async function stopCartTestMode(opts: {
  fromNumber: string;
  toNumber: string;
  waMessageId?: string;
}): Promise<void> {
  const phone = canonicalPhone(opts.fromNumber);
  const existing = await prisma.cartBookingThread.findUnique({
    where: { phone },
    select: { id: true, collected: true },
  });
  if (existing) {
    const prev = readCartTestCollected(existing.collected);
    await prisma.cartBookingThread.update({
      where: { id: existing.id },
      data: {
        status: "closed",
        collected: { ...prev, testMode: false },
      },
    });
  }

  await sendTestReply({
    to: phone,
    from: opts.toNumber,
    text: TEST_MODE_OFF_REPLY,
    replyToWaId: opts.waMessageId,
  });
}
