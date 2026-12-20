/**
 * Claim a boolean flag on CartBookingThread.collected before sending a
 * first-reply artefact, so a Meta retry or a second send in the same turn
 * cannot fire the photo, welcome, or Flow twice.
 */
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { customerFacingCollected, preserveCartTestFlags } from "./test-mode";

export async function claimCartCollectedFlag(opts: {
  threadId: string;
  flag: "firstReplySent";
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const thread = await tx.cartBookingThread.findUnique({
      where: { id: opts.threadId },
      select: { collected: true },
    });
    if (!thread) return false;
    const current = customerFacingCollected(thread.collected);
    if (current[opts.flag] === true) return false;
    await tx.cartBookingThread.update({
      where: { id: opts.threadId },
      data: {
        collected: preserveCartTestFlags(thread.collected, {
          ...current,
          [opts.flag]: true,
        }) as Prisma.InputJsonValue,
      },
    });
    return true;
  });
}

export async function claimCartInboundMessage(opts: {
  threadId: string;
  waMessageId?: string;
}): Promise<boolean> {
  const waMessageId = (opts.waMessageId ?? "").trim();
  if (!waMessageId) return true;
  return prisma.$transaction(async (tx) => {
    const thread = await tx.cartBookingThread.findUnique({
      where: { id: opts.threadId },
      select: { collected: true },
    });
    if (!thread) return false;
    const current = customerFacingCollected(thread.collected);
    if (current.lastHandledWaMessageId === waMessageId) return false;
    await tx.cartBookingThread.update({
      where: { id: opts.threadId },
      data: {
        collected: preserveCartTestFlags(thread.collected, {
          ...current,
          lastHandledWaMessageId: waMessageId,
        }) as Prisma.InputJsonValue,
      },
    });
    return true;
  });
}
