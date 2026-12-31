/**
 * Drinks and oat milk chosen in chat. The form lets customers skip the menu,
 * so they can send it at any step, including after the deposit. Oat milk is
 * charged per cup: before payment it means a fresh quotation, after the
 * deposit it goes on the remaining balance.
 */
import type { Prisma } from "@celsius/db";
import { sendPulse } from "@celsius/agents/src/pulse";
import { prisma } from "@/lib/prisma";
import {
  CART_OAT_MILK_RM_PER_CUP,
  CART_STATUS_DEPOSIT_PAID,
  cartAmountPaidRm,
  cartBookingBlocksNewQuote,
  cartOatMilkCupsFromNotes,
  parseCartFlowDrinks,
  remainingCartBalanceRm,
  whatsAppContactLabel,
  withCartMenuNotes,
} from "@celsius/shared";
import type { CollectedCartDetails } from "./flow-inbound";
import { preserveCartTestFlags } from "./test-mode";

export type SaveCartMenuResult = {
  /** What to tell the model. */
  text: string;
  packageNotes?: string;
  /** The total changed before payment: send a fresh quotation. */
  requote?: boolean;
  handoffReason?: string;
};

export async function saveCartMenu(opts: {
  threadId: string;
  phone: string;
  collected: CollectedCartDetails;
  previousCollected: unknown;
  drinks?: unknown;
  oatMilkCups?: unknown;
}): Promise<SaveCartMenuResult> {
  const drinks = parseCartFlowDrinks(opts.drinks);
  const oatAsked = typeof opts.oatMilkCups === "number" && Number.isFinite(opts.oatMilkCups);
  if (!drinks.length && !oatAsked) {
    return { text: "Nothing saved. Pass drinks from the event menu, or a number of oat milk cups." };
  }

  const booking = await prisma.cartBooking.findFirst({
    where: { phone: opts.phone },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      cups: true,
      packageNotes: true,
      totalRm: true,
      amountPaidRm: true,
      stripeBalanceCheckoutSessionId: true,
    },
  });
  const paid = booking && cartBookingBlocksNewQuote(booking.status) ? booking : null;
  const notes = paid ? paid.packageNotes : opts.collected.packageNotes;
  const billedCups = paid?.cups ?? opts.collected.cups ?? Infinity;
  const oatNow = cartOatMilkCupsFromNotes(notes);
  const oatNext = oatAsked ? Math.min(Math.max(0, Math.round(Number(opts.oatMilkCups))), billedCups) : oatNow;
  const packageNotes = withCartMenuNotes(notes, {
    ...(drinks.length ? { drinks } : {}),
    oatMilkCups: oatNext,
  });

  let text = `Saved: ${packageNotes}`;
  let remainingBalanceRm: number | undefined;
  if (paid) {
    const extraRm = (oatNext - oatNow) * CART_OAT_MILK_RM_PER_CUP;
    const wanted = `They want this menu: ${packageNotes}`;
    const teammate = {
      text: "Not saved. A teammate must change this because the payment is already set. Tell the customer a teammate will reply here.",
      handoffReason: `${wanted} The oat milk changes the total by RM ${extraRm.toFixed(2)}, but the balance link is already sent or paid.`,
    };
    // Once a balance link exists it asks for a fixed amount, so the total must not move.
    if (extraRm !== 0 && (paid.status !== CART_STATUS_DEPOSIT_PAID || paid.stripeBalanceCheckoutSessionId || paid.totalRm == null)) {
      return teammate;
    }
    const totalRm = Math.round((Number(paid.totalRm) + extraRm) * 100) / 100;
    const updated = await prisma.cartBooking.updateMany({
      where: {
        id: paid.id,
        status: paid.status,
        ...(extraRm !== 0 ? { stripeBalanceCheckoutSessionId: null, totalRm: paid.totalRm } : {}),
      },
      data: { packageNotes, ...(extraRm !== 0 ? { totalRm } : {}) },
    });
    if (updated.count === 0) return teammate;
    if (extraRm !== 0) {
      remainingBalanceRm = remainingCartBalanceRm(
        totalRm,
        cartAmountPaidRm({ id: paid.id, status: paid.status, amountPaidRm: Number(paid.amountPaidRm) }),
      );
      text += ` The new total is RM ${totalRm.toFixed(2)} and the remaining balance is RM ${remainingBalanceRm.toFixed(2)}, due 1 week before the event.`;
    }
    // The outlet was told about this booking when it was paid.
    await sendPulse(
      `<b>Coffee cart: ${opts.collected.customerName?.replace(/[<>&]/g, "") || whatsAppContactLabel(opts.phone)} chose their menu</b>\n` +
        `${packageNotes}${remainingBalanceRm != null ? `\nNew balance RM ${remainingBalanceRm.toFixed(2)}` : ""}`,
    ).catch((e) => console.error("[cart-closing] menu alert failed:", e instanceof Error ? e.message : e));
  } else if (opts.collected.quoteSent === true && oatNext !== oatNow) {
    return { text, packageNotes, requote: true };
  } else if (booking) {
    await prisma.cartBooking.updateMany({
      where: { id: booking.id, status: { in: ["quoted", "awaiting_deposit", "awaiting_full_payment"] } },
      data: { packageNotes },
    });
  }

  await prisma.cartBookingThread.update({
    where: { id: opts.threadId },
    data: {
      collected: preserveCartTestFlags(opts.previousCollected, {
        ...opts.collected,
        packageNotes,
        ...(remainingBalanceRm != null ? { remainingBalanceRm } : {}),
      }) as Prisma.InputJsonValue,
    },
  });
  return { text, packageNotes };
}
