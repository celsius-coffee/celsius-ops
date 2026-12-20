/**
 * Deterministic handlers for WhatsApp Flow nfm_reply and native location pins.
 * Recalculates pricing server-side. Never trusts client-submitted totals.
 */
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import {
  cartFlowSummary,
  formatCartVenueLocation,
  formatCartVenueText,
  missingCartBookingFields,
  parseCartBookingFlowResponse,
  stripCartWhatsAppCopy,
  type CartBookingDetails,
  type CartCupSize,
  type CartVenuePin,
} from "@celsius/shared";
import { fulfillCartBookingCheckout } from "./fulfill";
import { markCartThreadAwaitingVenue, sendCartLocationRequest } from "./interactive";
import {
  customerFacingCollected,
  preserveCartTestFlags,
} from "./test-mode";

export type CollectedCartDetails = CartBookingDetails & {
  awaitingVenue?: boolean;
  venueLat?: number;
  venueLng?: number;
  venueName?: string;
  venueAddress?: string;
  discountRm?: number;
};

export function readCollectedCartDetails(collected: unknown): CollectedCartDetails {
  return customerFacingCollected(collected) as CollectedCartDetails;
}

async function saveCollected(opts: {
  threadId: string;
  previous: unknown;
  next: CollectedCartDetails;
  customerName?: string | null;
  status?: string;
}) {
  await prisma.cartBookingThread.update({
    where: { id: opts.threadId },
    data: {
      collected: preserveCartTestFlags(opts.previous, opts.next as Record<string, unknown>) as Prisma.InputJsonValue,
      customerName: opts.customerName ?? undefined,
      status: opts.status ?? "quoted",
    },
  });
}

export async function handleCartBookingFlowReply(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  responseJson: string | Record<string, unknown> | null | undefined;
  replyToWaId?: string;
  now?: Date;
}): Promise<{ handled: boolean; reply: string; sendLocationRequest: boolean }> {
  let parsed;
  try {
    parsed = parseCartBookingFlowResponse(opts.responseJson, opts.now);
  } catch (e) {
    return {
      handled: true,
      reply: stripCartWhatsAppCopy(
        e instanceof Error
          ? `Could not read the booking form. ${e.message} Please try Book Coffee Cart again, or type the details here.`
          : "Could not read the booking form. Please try again, or type the details here.",
      ),
      sendLocationRequest: false,
    };
  }

  if (!parsed.plan) {
    return {
      handled: true,
      reply: "That event date is not available. Please pick a future date in Malaysia time.",
      sendLocationRequest: false,
    };
  }

  const previous = readCollectedCartDetails(opts.previousCollected);
  const next: CollectedCartDetails = {
    ...previous,
    customerName: parsed.details.customerName ?? undefined,
    eventDate: parsed.details.eventDate ?? undefined,
    eventTime: parsed.details.eventTime ?? undefined,
    cupSize: parsed.details.cupSize as CartCupSize,
    cups: parsed.details.cups ?? undefined,
    packageNotes: parsed.details.packageNotes ?? "none",
    location: parsed.details.location ?? previous.location,
    awaitingVenue: !parsed.venueKnown && !previous.location,
  };

  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
  });

  const summary = cartFlowSummary(parsed.details, parsed.plan);

  if (next.location && missingCartBookingFields(next).length === 0) {
    const fulfilled = await fulfillCartBookingCheckout({
      phone: opts.phone,
      fromNumber: opts.fromNumber,
      details: next,
    });
    if (fulfilled.ok) {
      await saveCollected({
        threadId: opts.threadId,
        previous: opts.previousCollected,
        next: { ...next, awaitingVenue: false },
        customerName: next.customerName,
        status: "awaiting_deposit",
      });
      return {
        handled: true,
        reply: stripCartWhatsAppCopy(fulfilled.reply),
        sendLocationRequest: false,
      };
    }
    return {
      handled: true,
      reply: stripCartWhatsAppCopy(`${summary}\n${fulfilled.error}`),
      sendLocationRequest: false,
    };
  }

  await markCartThreadAwaitingVenue({
    threadId: opts.threadId,
    previousCollected: opts.previousCollected,
    collected: next as Record<string, unknown>,
    customerName: next.customerName,
  });
  await sendCartLocationRequest({
    to: opts.phone,
    from: opts.fromNumber,
    replyToWaId: opts.replyToWaId,
  });
  return {
    handled: true,
    reply: stripCartWhatsAppCopy(
      `${summary}\nPlease share the venue. Tap Send location to drop a pin, or type the full address.`,
    ),
    sendLocationRequest: true,
  };
}

export async function handleCartBookingLocationPin(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  pin: CartVenuePin;
}): Promise<{ handled: boolean; reply: string }> {
  const formatted = formatCartVenueLocation(opts.pin);
  if (!formatted) {
    return {
      handled: true,
      reply: "Could not read that location pin. Please tap Send location again, or type the full venue address.",
    };
  }

  const previous = readCollectedCartDetails(opts.previousCollected);
  const next: CollectedCartDetails = {
    ...previous,
    location: formatted.location,
    venueLat: formatted.latitude ?? undefined,
    venueLng: formatted.longitude ?? undefined,
    venueName: formatted.name ?? undefined,
    venueAddress: formatted.address ?? undefined,
    awaitingVenue: false,
    packageNotes: previous.packageNotes?.trim() ? previous.packageNotes : "none",
  };

  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
  });

  const missing = missingCartBookingFields(next);
  if (missing.length) {
    return {
      handled: true,
      reply: stripCartWhatsAppCopy(
        `Venue pin saved.\n${formatted.location}\nStill need: ${missing.join(", ")}.`,
      ),
    };
  }

  const fulfilled = await fulfillCartBookingCheckout({
    phone: opts.phone,
    fromNumber: opts.fromNumber,
    details: next,
  });
  if (!fulfilled.ok) {
    return { handled: true, reply: stripCartWhatsAppCopy(fulfilled.error) };
  }
  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
    status: "awaiting_deposit",
  });
  return {
    handled: true,
    reply: stripCartWhatsAppCopy(`Venue pin saved.\n${fulfilled.reply}`),
  };
}

export async function handleCartTypedVenueIfAwaiting(opts: {
  threadId: string;
  phone: string;
  fromNumber: string;
  previousCollected: unknown;
  text: string;
}): Promise<{ handled: boolean; reply?: string }> {
  const previous = readCollectedCartDetails(opts.previousCollected);
  if (previous.awaitingVenue !== true) return { handled: false };
  const venue = formatCartVenueText(opts.text);
  if (!venue) return { handled: false };
  if (/\?$/.test(venue) || /^(hi|hello|hey|salam)\b/i.test(venue)) return { handled: false };

  const next: CollectedCartDetails = {
    ...previous,
    location: venue,
    awaitingVenue: false,
    packageNotes: previous.packageNotes?.trim() ? previous.packageNotes : "none",
  };
  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
  });

  const missing = missingCartBookingFields(next);
  if (missing.length) return { handled: false };

  const fulfilled = await fulfillCartBookingCheckout({
    phone: opts.phone,
    fromNumber: opts.fromNumber,
    details: next,
  });
  if (!fulfilled.ok) {
    return { handled: true, reply: stripCartWhatsAppCopy(fulfilled.error) };
  }
  await saveCollected({
    threadId: opts.threadId,
    previous: opts.previousCollected,
    next,
    customerName: next.customerName,
    status: "awaiting_deposit",
  });
  return {
    handled: true,
    reply: stripCartWhatsAppCopy(`Venue address saved.\n${fulfilled.reply}`),
  };
}
