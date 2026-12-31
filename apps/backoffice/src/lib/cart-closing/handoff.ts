/**
 * Hands a cart chat to a person: marks the thread "needs reply" for the Cart
 * WhatsApp inbox and tells the owner once on the pulse channel. The mark is
 * cleared when a person replies, pauses or resumes the AI from the inbox.
 * Never throws: a failed alert must not stop the customer's reply.
 */
import type { Prisma } from "@celsius/db";
import { sendPulse } from "@celsius/agents/src/pulse";
import { whatsAppContactLabel } from "@celsius/shared";
import { prisma } from "@/lib/prisma";
import { customerFacingCollected, isCartTestThread, preserveCartTestFlags } from "./test-mode";

const INBOX_URL = "https://backoffice.celsiuscoffee.com/ops/cart-inbox";

export const CART_HANDOFF_REPLY =
  "Thank you for your message. A teammate will reply to you here shortly.";
export const CART_UNREADABLE_REPLY =
  "Thank you. We cannot open voice notes, photos or files automatically here, so a teammate will check it.\n\nYou can also type your question and we will reply right away.";

export type CartNeedsHuman = { reason: string; at: string };

export function readCartNeedsHuman(collected: unknown): CartNeedsHuman | null {
  const raw = customerFacingCollected(collected).needsHuman;
  if (!raw || typeof raw !== "object") return null;
  const { reason, at } = raw as Partial<CartNeedsHuman>;
  return typeof reason === "string" && typeof at === "string" ? { reason, at } : null;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function handOffCartThread(opts: {
  threadId: string;
  reason: string;
  now?: Date;
}): Promise<void> {
  try {
    const thread = await prisma.cartBookingThread.findUnique({ where: { id: opts.threadId } });
    if (!thread) return;
    const alreadyWaiting = readCartNeedsHuman(thread.collected);
    const needsHuman: CartNeedsHuman = {
      reason: opts.reason.trim().slice(0, 300),
      at: alreadyWaiting?.at ?? (opts.now ?? new Date()).toISOString(),
    };
    await prisma.cartBookingThread.update({
      where: { id: thread.id },
      data: {
        collected: preserveCartTestFlags(thread.collected, {
          ...customerFacingCollected(thread.collected),
          needsHuman,
        }) as Prisma.InputJsonValue,
      },
    });
    if (alreadyWaiting) return;
    const who = thread.customerName?.trim() || whatsAppContactLabel(thread.phone);
    await sendPulse(
      `<b>Coffee cart: ${escapeHtml(who)} needs a reply${isCartTestThread(thread) ? " (TEST)" : ""}</b>\n` +
        `${escapeHtml(needsHuman.reason)}\n${INBOX_URL}`,
    );
  } catch (e) {
    console.error("[cart-closing] handoff failed:", e instanceof Error ? e.message : e);
  }
}

/** The collected details without the "needs reply" mark. */
export function withoutCartNeedsHuman(collected: unknown): Prisma.InputJsonValue {
  const next = { ...customerFacingCollected(collected) };
  delete next.needsHuman;
  return preserveCartTestFlags(collected, next) as Prisma.InputJsonValue;
}
