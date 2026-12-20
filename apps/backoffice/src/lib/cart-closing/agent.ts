/**
 * WhatsApp coffee-cart / catering closing agent.
 *
 * Handles customer enquiries on the existing Cloud API webhook. Collects
 * complete event details, quotes locked prices, and sends a PDF invoice plus
 * a Stripe Checkout link. Payment is RM 100 deposit when the event is >= 7
 * days away (MYT), otherwise full payment upfront. Never notifies Syafiq.
 * Human inbox replies pause AI.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import {
  describeWhatsAppSendError,
  formatCartQuote,
  missingCartBookingFields,
  parseCartEventDate,
  planCartPayment,
  quoteCartBooking,
  sendWhatsAppCloudPdf,
  sendWhatsAppCloudText,
  type CartCupSize,
} from "@celsius/shared";
import { createCartCheckoutLink, fetchCartInvoicePdf } from "./checkout";
import {
  customerFacingCollected,
  preserveCartTestFlags,
  readCartTestCollected,
} from "./test-mode";
import { canonicalPhone, isCartWindowOpen } from "./window";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.CART_CLOSING_MODEL || "claude-sonnet-4-6";

export interface CartInboundEvent {
  fromNumber: string;
  toNumber: string;
  text: string;
  waMessageId?: string;
  type?: string;
}

function agentEnabled(): boolean {
  if (process.env.CART_CLOSING_AGENT_ENABLED === "false") return false;
  return !!process.env.ANTHROPIC_API_KEY;
}

function stripEmDash(text: string): string {
  return text.replace(/\u2014/g, ",").replace(/\u2013/g, "-");
}

const SYSTEM = `You are the Celsius Coffee cart and catering closer on WhatsApp (+60 11-5459 5369).
Speak like a warm Malaysian teammate. Mix casual BM and English the way the customer does. Keep replies short. No corporate phrasing. Never use em-dashes.

You handle coffee cart / catering enquiries end to end:
- Answer questions about the cart, cups, and packages.
- Quote locked prices only. Never invent a discount.
- Collect ALL of these before quoting a formal package, issuing an invoice, or sending a payment link:
  customer name, event date (save as YYYY-MM-DD), event time/duration, full venue address, cup size (7 oz / 13 oz), cup quantity/package tier, and menu/setup notes (save "none" if they have none).
- When those details are in, send the PDF invoice and the Stripe Checkout link to lock the booking.

Locked prices:
- 7 oz: RM 7.90/cup for 100 cups, RM 6.90/cup for 200 cups, RM 5.90/cup for 300 cups.
- 13 oz: RM 11.80/cup.
- Event charge: RM 300 on every booking.

Payment rule (Malaysia time):
- Event date 7 or more days away: charge a flat RM 100 deposit now. Full balance payment is due 1 week (7 days) before the event.
- Event date fewer than 7 days away: require full payment upfront (package total + RM 300 event charge). Do not offer the RM 100 deposit.
- Never offer RM 200 or any other deposit.

Payment terms to state clearly: Full payment due 1 week before event; events within 7 days require full payment upfront.

If the customer asks about something that is not cart or catering, reply briefly and offer to help with a cart booking, or say a teammate can follow up.

Use tools for quotes, saving details, and creating the checkout link. Do not paste a made-up payment link.
Do not mention Syafiq or internal staff.`;

type Collected = {
  customerName?: string;
  eventDate?: string;
  eventTime?: string;
  location?: string;
  cupSize?: CartCupSize;
  cups?: number;
  packageNotes?: string;
};

async function loadHistory(phone: string, sinceIso?: string) {
  const tail = phone.slice(-9);
  const since = sinceIso ? new Date(sinceIso) : null;
  const rows = await prisma.whatsAppMessage.findMany({
    where: {
      OR: [{ fromNumber: { endsWith: tail } }, { toNumber: { endsWith: tail } }],
      ...(since && !Number.isNaN(since.getTime()) ? { timestamp: { gte: since } } : {}),
    },
    orderBy: { timestamp: "desc" },
    take: 24,
    select: { direction: true, body: true, type: true },
  });
  return rows.reverse();
}

async function sendCustomerReply(opts: {
  to: string;
  from: string;
  text: string;
  replyToWaId?: string;
  raw?: unknown;
}) {
  const body = stripEmDash(opts.text).trim();
  if (!body) return;
  const result = await sendWhatsAppCloudText(opts.to, body, {
    replyToWaId: opts.replyToWaId,
    previewUrl: /https?:\/\//i.test(body),
  });
  await recordOutboundMessage({
    waMessageId: result.messageId,
    fromNumber: opts.from,
    toNumber: opts.to,
    type: "text",
    body,
    status: result.ok ? "sent" : "failed",
    raw: {
      agent: "cart-closing",
      ...(opts.raw && typeof opts.raw === "object" ? opts.raw : {}),
      error: result.ok ? undefined : describeWhatsAppSendError(result),
    },
  });
  if (!result.ok) {
    console.error("[cart-closing] send failed:", describeWhatsAppSendError(result));
  }
}

async function sendInvoicePdf(opts: {
  to: string;
  from: string;
  bookingId: string;
  caption: string;
}) {
  try {
    const invoice = await fetchCartInvoicePdf(opts.bookingId);
    const result = await sendWhatsAppCloudPdf(opts.to, invoice.bytes, invoice.filename, opts.caption);
    await recordOutboundMessage({
      waMessageId: result.messageId,
      fromNumber: opts.from,
      toNumber: opts.to,
      type: "document",
      body: `[PDF] ${invoice.filename}`,
      status: result.ok ? "sent" : "failed",
      raw: {
        agent: "cart-closing",
        bookingId: opts.bookingId,
        error: result.ok ? undefined : describeWhatsAppSendError(result),
      },
    });
    if (!result.ok) {
      console.error("[cart-closing] invoice PDF send failed:", describeWhatsAppSendError(result));
    }
    return result.ok;
  } catch (e) {
    console.error("[cart-closing] invoice PDF failed:", e instanceof Error ? e.message : e);
    return false;
  }
}

export async function handleCartClosingInbound(evt: CartInboundEvent): Promise<boolean> {
  try {
    if (evt.type && evt.type !== "text") return false;
    const text = (evt.text || "").trim();
    if (!text) return false;

    const phone = canonicalPhone(evt.fromNumber);
    const tail = phone.slice(-8);
    const suppliers = await prisma.supplier.findMany({
      where: { phone: { not: null } },
      select: { phone: true },
    });
    const isSupplier = suppliers.some((s) => {
      const sd = (s.phone ?? "").replace(/[^0-9]/g, "");
      return sd === phone || (sd.length >= 8 && sd.slice(-8) === tail);
    });
    if (isSupplier) return false;

    const thread = await prisma.cartBookingThread.upsert({
      where: { phone },
      create: { phone, lastInboundAt: new Date(), status: "open" },
      update: { lastInboundAt: new Date() },
    });

    if (!agentEnabled()) return true;

    if (thread.aiPaused) {
      console.log(`[cart-closing] AI paused for ${phone}, waiting for human`);
      return true;
    }

    if (!(await isCartWindowOpen(phone))) {
      console.warn(`[cart-closing] 24h window closed for ${phone}`);
      return true;
    }

    const testMeta = readCartTestCollected(thread.collected);
    const history = await loadHistory(
      phone,
      testMeta.testMode === true ? testMeta.testStartedAt : undefined,
    );
    const collected = customerFacingCollected(thread.collected) as Collected;

    const tools: Anthropic.Tool[] = [
      {
        name: "quote_price",
        description:
          "Quote locked cart prices. Include eventDate (YYYY-MM-DD) so the quote states deposit vs full payment.",
        input_schema: {
          type: "object",
          properties: {
            cupSize: { type: "string", enum: ["7oz", "13oz"] },
            cups: { type: "number" },
            eventDate: { type: "string" },
          },
          required: ["cupSize", "cups"],
        },
      },
      {
        name: "save_event_details",
        description:
          "Save collected event details. Need customer name, event date, time/duration, full venue address, cup size, cups, and menu/setup notes.",
        input_schema: {
          type: "object",
          properties: {
            customerName: { type: "string" },
            eventDate: { type: "string" },
            eventTime: { type: "string" },
            location: { type: "string" },
            cupSize: { type: "string", enum: ["7oz", "13oz"] },
            cups: { type: "number" },
            packageNotes: { type: "string" },
          },
        },
      },
      {
        name: "create_checkout_link",
        description:
          "Create the Stripe Checkout link and PDF invoice. Only call when name, date, time, full venue address, cup size, cups, and notes are known.",
        input_schema: { type: "object", properties: {} },
      },
    ];

    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content:
          `Saved details so far: ${JSON.stringify(collected)}\n\n` +
          history
            .map((m) => `${m.direction === "inbound" ? "Customer" : "Celsius"}: ${m.body ?? `[${m.type}]`}`)
            .join("\n"),
      },
    ];

    let reply = "";
    for (let i = 0; i < 4; i++) {
      const resp = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 700,
        system: SYSTEM,
        tools,
        messages,
      });

      const toolUses = resp.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      const texts = resp.content.filter((b): b is Anthropic.TextBlock => b.type === "text");
      if (texts.length) reply = texts.map((t) => t.text).join("\n").trim();

      if (!toolUses.length) break;

      messages.push({ role: "assistant", content: resp.content });
      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      let nextCollected = { ...collected, ...(customerFacingCollected(thread.collected) as Collected) };

      for (const tool of toolUses) {
        const input = (tool.input ?? {}) as Record<string, unknown>;
        let resultText = "";
        try {
          if (tool.name === "quote_price") {
            const cupSize = input.cupSize === "13oz" ? "13oz" : "7oz";
            const cups = Number(input.cups);
            const eventDateRaw =
              (typeof input.eventDate === "string" && input.eventDate) || nextCollected.eventDate;
            const eventDate = parseCartEventDate(eventDateRaw);
            const quote = quoteCartBooking(cupSize, cups);
            if (eventDate) {
              const plan = planCartPayment(cupSize, cups, eventDate);
              resultText = formatCartQuote(quote, plan);
            } else {
              resultText =
                formatCartQuote(quote) +
                "\nNeed the event date before confirming deposit vs full payment. Full payment due 1 week before event; events within 7 days require full payment upfront.";
            }
          } else if (tool.name === "save_event_details") {
            const parsedDate =
              typeof input.eventDate === "string" ? parseCartEventDate(input.eventDate) : null;
            nextCollected = {
              ...nextCollected,
              ...(typeof input.customerName === "string" ? { customerName: input.customerName } : {}),
              ...(typeof input.eventDate === "string"
                ? { eventDate: parsedDate ?? input.eventDate }
                : {}),
              ...(typeof input.eventTime === "string" ? { eventTime: input.eventTime } : {}),
              ...(typeof input.location === "string" ? { location: input.location } : {}),
              ...(input.cupSize === "13oz" || input.cupSize === "7oz" ? { cupSize: input.cupSize } : {}),
              ...(typeof input.cups === "number" ? { cups: input.cups } : {}),
              ...(typeof input.packageNotes === "string" ? { packageNotes: input.packageNotes } : {}),
            };
            await prisma.cartBookingThread.update({
              where: { id: thread.id },
              data: {
                collected: preserveCartTestFlags(
                  thread.collected,
                  nextCollected as Record<string, unknown>,
                ) as Prisma.InputJsonValue,
                customerName: nextCollected.customerName ?? thread.customerName,
                status: "quoted",
              },
            });
            const missing = missingCartBookingFields(nextCollected);
            resultText = missing.length
              ? `Saved: ${JSON.stringify(nextCollected)}. Still missing: ${missing.join(", ")}.`
              : `Saved complete details: ${JSON.stringify(nextCollected)}`;
          } else if (tool.name === "create_checkout_link") {
            const latest = await prisma.cartBookingThread.findUnique({ where: { id: thread.id } });
            const c = {
              ...nextCollected,
              ...(customerFacingCollected(latest?.collected ?? thread.collected) as Collected),
            };
            const missing = missingCartBookingFields(c);
            if (missing.length) {
              resultText = `Missing details. Need ${missing.join(", ")} before creating the invoice and checkout link.`;
            } else {
              const checkout = await createCartCheckoutLink({
                phone,
                customerName: c.customerName,
                eventDate: c.eventDate,
                eventTime: c.eventTime,
                location: c.location,
                cupSize: c.cupSize!,
                cups: c.cups!,
                packageNotes: c.packageNotes,
              });
              const pdfSent = await sendInvoicePdf({
                to: phone,
                from: evt.toNumber,
                bookingId: checkout.bookingId,
                caption:
                  checkout.paymentMode === "deposit"
                    ? `Invoice ${checkout.invoiceNumber}. RM 100 deposit due now. Full balance payment is due 1 week (7 days) before the event.`
                    : `Invoice ${checkout.invoiceNumber}. Full payment of RM ${checkout.amountDueNowRm.toFixed(2)} is due now because the event is within 7 days.`,
              });
              const payLine =
                checkout.paymentMode === "deposit"
                  ? `Checkout link for RM ${checkout.amountDueNowRm.toFixed(2)} deposit: ${checkout.checkoutUrl}. Remaining balance RM ${checkout.remainingBalanceRm.toFixed(2)} is due 1 week (7 days) before the event.`
                  : `Checkout link for full payment RM ${checkout.amountDueNowRm.toFixed(2)}: ${checkout.checkoutUrl}. This event is within 7 days, so full payment is required upfront.`;
              resultText = `${payLine} Invoice ${checkout.invoiceNumber} PDF ${pdfSent ? "sent" : "could not be sent, share the payment link anyway"}.`;
            }
          } else {
            resultText = "Unknown tool";
          }
        } catch (e) {
          resultText = e instanceof Error ? e.message : String(e);
        }
        toolResults.push({ type: "tool_result", tool_use_id: tool.id, content: resultText });
      }
      messages.push({ role: "user", content: toolResults });
    }

    if (!reply) {
      reply =
        "Hi, thanks for messaging Celsius. Nak book coffee cart ke? Share nama, date, time, full venue address, cup size, anggaran cups, and any menu notes, nanti I quote.";
    }

    await sendCustomerReply({
      to: phone,
      from: evt.toNumber,
      text: reply,
      replyToWaId: evt.waMessageId,
    });
    return true;
  } catch (e) {
    console.error("[cart-closing] inbound failed:", e);
    return false;
  }
}
