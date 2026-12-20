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
  CART_CLOSING_FALLBACK_REPLY,
  cartFirstEnquiryReply,
  describeWhatsAppSendError,
  formatCartQuote,
  isCartBookingFlowConfigured,
  isSimpleCartOpener,
  missingCartBookingFields,
  parseCartEventDate,
  planCartPayment,
  quoteCartBooking,
  clampCartDiscountRm,
  CART_MAX_DISCOUNT_RM,
  recommendCartPackageCups,
  cartBrandingFromNotes,
  withCartBrandingNotes,
  sendWhatsAppCloudText,
  stripCartWhatsAppCopy,
  type CartCupSize,
  type CartVenuePin,
} from "@celsius/shared";
import {
  customerFacingCollected,
  preserveCartTestFlags,
  readCartTestCollected,
} from "./test-mode";
import { CART_CLOSING_SYSTEM } from "./prompt";
import { canonicalPhone, isCartWindowOpen } from "./window";
import { fulfillCartBookingCheckout } from "./fulfill";
import {
  customerAskedForCartPhoto,
  sendCartBookingFlowMessage,
  sendCartHeroPhoto,
  sendCartLocationRequest,
} from "./interactive";
import {
  handleCartBookingFlowReply,
  handleCartBookingLocationPin,
  handleCartTypedVenueIfAwaiting,
} from "./flow-inbound";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.CART_CLOSING_MODEL || "claude-sonnet-4-6";

export interface CartInboundEvent {
  fromNumber: string;
  toNumber: string;
  text: string;
  waMessageId?: string;
  type?: string;
  nfmReplyJson?: string | null;
  location?: CartVenuePin | null;
}

function agentEnabled(): boolean {
  if (process.env.CART_CLOSING_AGENT_ENABLED === "false") return false;
  return !!process.env.ANTHROPIC_API_KEY;
}

const SYSTEM = CART_CLOSING_SYSTEM;

type Collected = {
  customerName?: string;
  eventDate?: string;
  eventTime?: string;
  location?: string;
  cupSize?: CartCupSize;
  cups?: number;
  packageNotes?: string;
  cartPhotoSent?: boolean;
  firstReplySent?: boolean;
  discountRm?: number;
  branding?: boolean;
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
  const body = stripCartWhatsAppCopy(opts.text);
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

function inboundKind(evt: CartInboundEvent): "text" | "nfm_reply" | "location" | null {
  if (evt.type === "interactive" || evt.nfmReplyJson) return "nfm_reply";
  if (evt.type === "location" || evt.location) return "location";
  if (!evt.type || evt.type === "text") return "text";
  return null;
}

export async function handleCartClosingInbound(evt: CartInboundEvent): Promise<boolean> {
  try {
    const kind = inboundKind(evt);
    if (!kind) return false;
    const text = (evt.text || "").trim();
    if (kind === "text" && !text) return false;
    if (kind === "nfm_reply" && !evt.nfmReplyJson) return false;
    if (kind === "location" && !evt.location) return false;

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

    if (!agentEnabled() && kind === "text") return true;

    if (thread.aiPaused) {
      console.log(`[cart-closing] AI paused for ${phone}, waiting for human`);
      return true;
    }

    if (!(await isCartWindowOpen(phone))) {
      console.warn(`[cart-closing] 24h window closed for ${phone}`);
      return true;
    }

    if (kind === "nfm_reply") {
      const handled = await handleCartBookingFlowReply({
        threadId: thread.id,
        phone,
        fromNumber: evt.toNumber,
        previousCollected: thread.collected,
        responseJson: evt.nfmReplyJson,
        replyToWaId: evt.waMessageId,
      });
      if (handled.reply) {
        await sendCustomerReply({
          to: phone,
          from: evt.toNumber,
          text: handled.reply,
          replyToWaId: evt.waMessageId,
        });
      }
      return true;
    }

    if (kind === "location") {
      const handled = await handleCartBookingLocationPin({
        threadId: thread.id,
        phone,
        fromNumber: evt.toNumber,
        previousCollected: thread.collected,
        pin: evt.location!,
      });
      if (handled.reply) {
        await sendCustomerReply({
          to: phone,
          from: evt.toNumber,
          text: handled.reply,
          replyToWaId: evt.waMessageId,
        });
      }
      return true;
    }

    const typedVenue = await handleCartTypedVenueIfAwaiting({
      threadId: thread.id,
      phone,
      fromNumber: evt.toNumber,
      previousCollected: thread.collected,
      text,
    });
    if (typedVenue.handled && typedVenue.reply) {
      await sendCustomerReply({
        to: phone,
        from: evt.toNumber,
        text: typedVenue.reply,
        replyToWaId: evt.waMessageId,
      });
      return true;
    }

    if (!agentEnabled()) return true;

    const latestThread = typedVenue.handled
      ? ((await prisma.cartBookingThread.findUnique({ where: { id: thread.id } })) ?? thread)
      : thread;

    const testMeta = readCartTestCollected(latestThread.collected);
    const history = await loadHistory(
      phone,
      testMeta.testMode === true ? testMeta.testStartedAt : undefined,
    );
    const collected = customerFacingCollected(latestThread.collected) as Collected;

    const shouldSendPhoto = collected.cartPhotoSent !== true || customerAskedForCartPhoto(text);
    if (shouldSendPhoto) {
      const photo = await sendCartHeroPhoto({
        to: phone,
        from: evt.toNumber,
        replyToWaId: evt.waMessageId,
      });
      if (photo.ok) {
        collected.cartPhotoSent = true;
        await prisma.cartBookingThread.update({
          where: { id: latestThread.id },
          data: {
            collected: preserveCartTestFlags(latestThread.collected, {
              ...collected,
              cartPhotoSent: true,
            }) as Prisma.InputJsonValue,
          },
        });
      }
    }

    const isFirstEnquiry = collected.firstReplySent !== true;
    if (isFirstEnquiry) {
      const flowAvailable = isCartBookingFlowConfigured();
      const welcome = cartFirstEnquiryReply({ bookingFormAvailable: flowAvailable });
      if (flowAvailable) {
        const sent = await sendCartBookingFlowMessage({
          to: phone,
          from: evt.toNumber,
          replyToWaId: evt.waMessageId,
          body: welcome,
        });
        if (!sent.ok) {
          await sendCustomerReply({
            to: phone,
            from: evt.toNumber,
            text: cartFirstEnquiryReply({ bookingFormAvailable: false }),
            replyToWaId: evt.waMessageId,
          });
        }
      } else {
        await sendCustomerReply({
          to: phone,
          from: evt.toNumber,
          text: welcome,
          replyToWaId: evt.waMessageId,
        });
      }
      collected.firstReplySent = true;
      const currentThread = await prisma.cartBookingThread.findUnique({ where: { id: latestThread.id } });
      await prisma.cartBookingThread.update({
        where: { id: latestThread.id },
        data: {
          collected: preserveCartTestFlags(currentThread?.collected ?? latestThread.collected, {
            ...collected,
            cartPhotoSent: collected.cartPhotoSent === true,
            firstReplySent: true,
          }) as Prisma.InputJsonValue,
        },
      });
      if (isSimpleCartOpener(text)) {
        return true;
      }
    }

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
            branding: { type: "boolean" },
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
            branding: { type: "boolean" },
          },
        },
      },
      {
        name: "apply_closing_discount",
        description:
          "Apply a closing discount only after the customer explicitly negotiates or pushes back on price. Hard cap RM 100. Never call this unless they asked for a lower price.",
        input_schema: {
          type: "object",
          properties: {
            discountRm: { type: "number" },
          },
          required: ["discountRm"],
        },
      },
      {
        name: "create_checkout_link",
        description:
          "Create the Stripe Checkout link and PDF invoice. Only call when name, date, time, full venue address, cup size, cups, and notes are known.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "send_booking_flow",
        description:
          "Send the WhatsApp booking Flow with a Book Coffee Cart button. Use once the customer wants to book or asks for a quote. If this tool says the Flow is not configured, continue the conversation.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "request_venue_location",
        description:
          "Send WhatsApp's native Send location button so the customer can drop a venue pin. They may also type the address.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "send_cart_photo",
        description:
          "Send the live mobile espresso bar photo from celsiuscoffee.com/events. Use on the first enquiry or when they ask how the cart looks or what is included.",
        input_schema: { type: "object", properties: {} },
      },
    ];

    const firstEnquiryNote = isFirstEnquiry
      ? "First enquiry welcome and booking form were already sent. Do not repeat the welcome.\n\n"
      : "";
    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content:
          firstEnquiryNote +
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
      let nextCollected = { ...collected, ...(customerFacingCollected(latestThread.collected) as Collected) };

      for (const tool of toolUses) {
        const input = (tool.input ?? {}) as Record<string, unknown>;
        let resultText = "";
        try {
          if (tool.name === "quote_price") {
            const cupSize = input.cupSize === "13oz" ? "13oz" : "7oz";
            const estimated = Number(input.cups);
            const cups = recommendCartPackageCups(estimated);
            const eventDateRaw =
              (typeof input.eventDate === "string" && input.eventDate) || nextCollected.eventDate;
            const eventDate = parseCartEventDate(eventDateRaw);
            const branding = input.branding === true || nextCollected.branding === true;
            const quote = quoteCartBooking(cupSize, cups, branding);
            if (eventDate) {
              const plan = planCartPayment(cupSize, cups, eventDate, new Date(), nextCollected.discountRm ?? 0, branding);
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
              ...(typeof input.cups === "number" ? { cups: recommendCartPackageCups(input.cups) } : {}),
              ...(typeof input.packageNotes === "string" ? { packageNotes: input.packageNotes } : {}),
              ...(typeof input.branding === "boolean" ? { branding: input.branding } : {}),
            };
            if (nextCollected.branding === true || cartBrandingFromNotes(nextCollected.packageNotes)) {
              nextCollected.branding = true;
              nextCollected.packageNotes = withCartBrandingNotes(nextCollected.packageNotes, true);
            }
            await prisma.cartBookingThread.update({
              where: { id: latestThread.id },
              data: {
                collected: preserveCartTestFlags(
                  latestThread.collected,
                  nextCollected as Record<string, unknown>,
                ) as Prisma.InputJsonValue,
                customerName: nextCollected.customerName ?? latestThread.customerName,
                status: "quoted",
              },
            });
            const missing = missingCartBookingFields(nextCollected);
            resultText = missing.length
              ? `Saved: ${JSON.stringify(nextCollected)}. Still missing: ${missing.join(", ")}.`
              : `Saved complete details: ${JSON.stringify(nextCollected)}`;
          } else if (tool.name === "apply_closing_discount") {
            const requested = Number(input.discountRm);
            if (!Number.isFinite(requested) || requested <= 0) {
              resultText = "No discount applied. Quote the standard listed price.";
            } else if (requested > CART_MAX_DISCOUNT_RM) {
              nextCollected = { ...nextCollected, discountRm: CART_MAX_DISCOUNT_RM };
              await prisma.cartBookingThread.update({
                where: { id: latestThread.id },
                data: {
                  collected: preserveCartTestFlags(latestThread.collected, {
                    ...nextCollected,
                    discountRm: CART_MAX_DISCOUNT_RM,
                  }) as Prisma.InputJsonValue,
                },
              });
              resultText =
                "Customer asked for more than RM 100 off. Hold at RM 100 max and offer to check with the boss or team. Do not go above RM 100.";
            } else {
              const discountRm = clampCartDiscountRm(requested);
              nextCollected = { ...nextCollected, discountRm };
              await prisma.cartBookingThread.update({
                where: { id: latestThread.id },
                data: {
                  collected: preserveCartTestFlags(latestThread.collected, {
                    ...nextCollected,
                    discountRm,
                  }) as Prisma.InputJsonValue,
                },
              });
              resultText = `Closing discount of RM ${discountRm.toFixed(2)} saved. Cap is RM 100. Use this discounted total on checkout and the invoice.`;
            }
          } else if (tool.name === "create_checkout_link") {
            const latest = await prisma.cartBookingThread.findUnique({ where: { id: latestThread.id } });
            const c = {
              ...nextCollected,
              ...(customerFacingCollected(latest?.collected ?? latestThread.collected) as Collected),
            };
            const fulfilled = await fulfillCartBookingCheckout({
              phone,
              fromNumber: evt.toNumber,
              details: c,
            });
            resultText = fulfilled.ok ? fulfilled.reply : fulfilled.error;
          } else if (tool.name === "send_booking_flow") {
            if (!isCartBookingFlowConfigured()) {
              resultText =
                "WhatsApp cart booking Flow is not configured. Continue the consultative conversation and collect details in chat.";
            } else {
              const sent = await sendCartBookingFlowMessage({
                to: phone,
                from: evt.toNumber,
                replyToWaId: evt.waMessageId,
              });
              resultText = sent.ok
                ? "Booking Flow sent with the Book Coffee Cart button."
                : sent.error || "Could not send the booking Flow.";
            }
          } else if (tool.name === "send_cart_photo") {
            const sent = await sendCartHeroPhoto({
              to: phone,
              from: evt.toNumber,
              replyToWaId: evt.waMessageId,
            });
            resultText = sent.ok
              ? "Cart photo sent."
              : sent.error || "Could not send the cart photo.";
          } else if (tool.name === "request_venue_location") {
            const sent = await sendCartLocationRequest({
              to: phone,
              from: evt.toNumber,
              replyToWaId: evt.waMessageId,
            });
            resultText = sent.ok
              ? "Native Send location button sent. The customer can drop a pin or type the venue address."
              : sent.error || "Could not send the location request.";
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
      reply = CART_CLOSING_FALLBACK_REPLY;
    }

    await sendCustomerReply({
      to: phone,
      from: evt.toNumber,
      text: stripCartWhatsAppCopy(reply),
      replyToWaId: evt.waMessageId,
    });
    return true;
  } catch (e) {
    console.error("[cart-closing] inbound failed:", e);
    return false;
  }
}
