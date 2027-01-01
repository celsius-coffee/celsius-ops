/**
 * A cart reply WhatsApp did not deliver leaves the customer waiting in silence,
 * so the chat is marked "Needs reply" and the owner is told. Never throws.
 */
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { handOffCartThread } from "./handoff";

export function undeliveredReason(error?: string | null): string {
  return `Our last message did not reach them. WhatsApp said: ${error || "no reason given"}`;
}

const readRaw = (raw: unknown): { agent?: string; error?: string } =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as { agent?: string; error?: string }) : {};

/** After answering: was the last thing we sent refused? An earlier refusal that a fallback fixed is fine. */
export async function flagUndeliveredCartReply(phone: string, since: Date): Promise<void> {
  try {
    const last = await prisma.whatsAppMessage.findFirst({
      where: { direction: "outbound", toNumber: phone, createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      select: { status: true, raw: true },
    });
    if (last?.status !== "failed") return;
    const thread = await prisma.cartBookingThread.findUnique({ where: { phone }, select: { id: true } });
    if (thread) await handOffCartThread({ threadId: thread.id, reason: undeliveredReason(readRaw(last.raw).error) });
  } catch (e) {
    console.error("[cart-closing] delivery check failed:", e instanceof Error ? e.message : e);
  }
}

/** WhatsApp accepted a cart message, then reported later that it could not deliver it. */
export async function recordCartDeliveryFailure(waMessageId: string, error?: string): Promise<void> {
  try {
    const sent = await prisma.whatsAppMessage.findUnique({
      where: { waMessageId },
      select: { id: true, direction: true, toNumber: true, status: true, raw: true },
    });
    if (!sent || sent.direction !== "outbound" || sent.status === "failed") return;
    const raw = readRaw(sent.raw);
    if (raw.agent !== "cart-closing") return;
    await prisma.whatsAppMessage.update({
      where: { id: sent.id },
      data: { status: "failed", raw: { ...raw, error: error ?? "not delivered" } as Prisma.InputJsonValue },
    });
    const thread = await prisma.cartBookingThread.findUnique({ where: { phone: sent.toNumber }, select: { id: true } });
    if (thread) await handOffCartThread({ threadId: thread.id, reason: undeliveredReason(error) });
  } catch (e) {
    console.error("[cart-closing] delivery failure not recorded:", e instanceof Error ? e.message : e);
  }
}
