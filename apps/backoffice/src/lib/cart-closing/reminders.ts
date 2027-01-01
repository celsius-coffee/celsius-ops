/**
 * WhatsApp reminders for unpaid coffee-cart quotes and deposits.
 * Sends at most once per stage, two hours later or the next morning when that
 * falls at night, and only while the 24-hour customer-service window is open.
 */
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import {
  buildCartDepositReminder,
  buildCartQuoteReminder,
  cartBookingBlocksNewQuote,
  quoteCartBooking,
  cartOatMilkCupsFromNotes,
} from "@celsius/shared";
import { sendCartPayCta, sendCartQuoteActionButtons } from "./interactive";
import { isCartWindowOpen } from "./window";
import { undeliveredReason } from "./delivery";
import { preserveCartTestFlags } from "./test-mode";
import { cartCheckoutIsFresh, readCollectedCartDetails, type CollectedCartDetails } from "./flow-inbound";
import { handOffCartThread, readCartNeedsHuman } from "./handoff";

const REMINDER_DELAY_MS = 2 * 60 * 60 * 1000;
const REMINDER_LATEST_MS = 23 * 60 * 60 * 1000;
/** Malaysia hours a reminder may go out: 9 AM until 10 PM. */
const REMINDER_FROM_HOUR = 9;
const REMINDER_UNTIL_HOUR = 22;

export function cartReminderDue(opts: {
  sentAt?: string | null;
  alreadySent?: boolean;
  now?: Date;
}): boolean {
  if (opts.alreadySent === true) return false;
  if (!opts.sentAt) return false;
  const sent = new Date(opts.sentAt);
  if (Number.isNaN(sent.getTime())) return false;
  const now = opts.now ?? new Date();
  const age = now.getTime() - sent.getTime();
  if (age < REMINDER_DELAY_MS || age >= REMINDER_LATEST_MS) return false;
  const mytHour = (now.getUTCHours() + 8) % 24;
  return mytHour >= REMINDER_FROM_HOUR && mytHour < REMINDER_UNTIL_HOUR;
}

async function saveReminderFlag(opts: {
  threadId: string;
  previous: unknown;
  next: CollectedCartDetails;
}) {
  await prisma.cartBookingThread.update({
    where: { id: opts.threadId },
    data: {
      collected: preserveCartTestFlags(opts.previous, opts.next as Record<string, unknown>) as Prisma.InputJsonValue,
    },
  });
}

export async function runCartClosingReminders(now: Date = new Date()): Promise<{
  considered: number;
  quoteReminders: number;
  depositReminders: number;
}> {
  const threads = await prisma.cartBookingThread.findMany({
    where: {
      aiPaused: false,
      status: { in: ["quoted", "awaiting_deposit", "awaiting_full_payment"] },
    },
    take: 200,
  });

  let quoteReminders = 0;
  let depositReminders = 0;
  const fromNumber = (process.env.WHATSAPP_DISPLAY_NUMBER || "").replace(/[^0-9]/g, "");

  for (const thread of threads) {
    const collected = readCollectedCartDetails(thread.collected);
    if (collected.quoteSent !== true) continue;
    // A person owes this customer an answer; a "tap Proceed" nudge would talk over it.
    if (readCartNeedsHuman(thread.collected)) continue;
    if (!(await isCartWindowOpen(thread.phone, now))) continue;

    const booking = await prisma.cartBooking.findFirst({
      where: { phone: thread.phone },
      orderBy: { createdAt: "desc" },
      select: { status: true },
    });
    if (booking && cartBookingBlocksNewQuote(booking.status)) continue;

    if (
      collected.termsSent !== true &&
      cartReminderDue({ sentAt: collected.quoteSentAt, alreadySent: collected.quoteReminderSent, now })
    ) {
      const body = buildCartQuoteReminder({
        customerName: collected.customerName ?? thread.customerName,
        eventDate: collected.eventDate,
        quote:
          collected.cupSize && collected.cups
            ? quoteCartBooking(
                collected.cupSize === "13oz" ? "13oz" : "7oz",
                Number(collected.requestedCups ?? collected.cups),
                collected.branding === true,
                cartOatMilkCupsFromNotes(collected.packageNotes),
              )
            : null,
      });
      const sent = await sendCartQuoteActionButtons({
        to: thread.phone,
        from: fromNumber,
        body,
      });
      if (sent.ok) {
        await saveReminderFlag({
          threadId: thread.id,
          previous: thread.collected,
          next: { ...collected, quoteReminderSent: true },
        });
        quoteReminders += 1;
      } else {
        await handOffCartThread({ threadId: thread.id, reason: undeliveredReason(sent.error), now });
      }
      continue;
    }

    if (
      collected.termsSent === true &&
      collected.checkoutUrl &&
      collected.paymentMode &&
      collected.amountDueNowRm != null &&
      cartCheckoutIsFresh(collected, now) &&
      cartReminderDue({ sentAt: collected.termsSentAt, alreadySent: collected.depositReminderSent, now })
    ) {
      const body = buildCartDepositReminder({
        customerName: collected.customerName ?? thread.customerName,
        eventDate: collected.eventDate,
        paymentMode: collected.paymentMode,
        amountDueNowRm: collected.amountDueNowRm,
      });
      const sent = await sendCartPayCta({
        to: thread.phone,
        from: fromNumber,
        body,
        checkoutUrl: collected.checkoutUrl,
        paymentMode: collected.paymentMode,
      });
      if (sent.ok) {
        await saveReminderFlag({
          threadId: thread.id,
          previous: thread.collected,
          next: { ...collected, depositReminderSent: true },
        });
        depositReminders += 1;
      } else {
        await handOffCartThread({ threadId: thread.id, reason: undeliveredReason(sent.error), now });
      }
    }
  }

  return { considered: threads.length, quoteReminders, depositReminders };
}
