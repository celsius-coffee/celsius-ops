/**
 * WhatsApp coffee-cart closing agent.
 *
 * One agent owns the conversation. Form submissions and button taps advance
 * the approved mockup steps. Every typed message comes here: the agent
 * answers, then brings the customer back to the current step. Fixed step
 * messages are sent by tools and are never rewritten.
 */
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/prisma";
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import {
  CART_ALREADY_PAID_REPLY,
  CART_CLOSING_FALLBACK_REPLY,
  buildCartPayCtaBody,
  cartBookingBlocksNewQuote,
  describeWhatsAppSendError,
  formatCartQuote,
  isCartBookingFlowConfigured,
  isSimpleCartOpener,
  parseCartEventDate,
  parseCartQuoteEdit,
  planCartPayment,
  quoteCartBooking,
  sendWhatsAppCloudText,
  stripCartWhatsAppCopy,
  type CartCupSize,
  type CartVenuePin,
} from "@celsius/shared";
import {
  customerFacingCollected,
  readCartTestCollected,
} from "./test-mode";
import { CART_CLOSING_SYSTEM } from "./prompt";
import { canonicalPhone, isCartWindowOpen } from "./window";
import {
  sendCartBookingFlowMessage,
  sendCartPayCta,
  sendCartQuoteActionButtons,
} from "./interactive";
import {
  handleCartBookingFlowReply,
  handleCartBookingLocationPin,
  handleCartClosingButton,
  readCollectedCartDetails,
  sendCartProceedPayment,
  sendCartQuotationWithCheckout,
  type CollectedCartDetails,
} from "./flow-inbound";
import { sendCartFirstEnquiry } from "./first-reply";
import { claimCartCollectedFlag, claimCartInboundMessage } from "./claim-flag";
import { cartClosingStep, cartClosingStepLabel, type CartClosingStep } from "./step";

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.CART_CLOSING_MODEL || "claude-sonnet-4-6";

export interface CartInboundEvent {
  fromNumber: string;
  toNumber: string;
  text: string;
  waMessageId?: string;
  type?: string;
  nfmReplyJson?: string | null;
  buttonReplyId?: string | null;
  buttonReplyTitle?: string | null;
  location?: CartVenuePin | null;
}

function agentEnabled(): boolean {
  if (process.env.CART_CLOSING_AGENT_ENABLED === "false") return false;
  return !!process.env.ANTHROPIC_API_KEY;
}

type Collected = CollectedCartDetails & {
  firstReplySent?: boolean;
  lastHandledWaMessageId?: string;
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

function inboundKind(evt: CartInboundEvent): "text" | "nfm_reply" | "button_reply" | "location" | null {
  if (evt.nfmReplyJson) return "nfm_reply";
  if (evt.buttonReplyId || evt.buttonReplyTitle) return "button_reply";
  if (evt.type === "location" || evt.location) return "location";
  if (!evt.type || evt.type === "text") return "text";
  return null;
}

async function latestBookingStatus(phone: string): Promise<string | null> {
  const booking = await prisma.cartBooking.findFirst({
    where: { phone },
    orderBy: { createdAt: "desc" },
    select: { status: true },
  });
  return booking?.status ?? null;
}

async function bringBackToStep(opts: {
  step: CartClosingStep;
  phone: string;
  fromNumber: string;
  collected: Collected;
  reply: string;
  replyToWaId?: string;
}): Promise<void> {
  const cleanReply = stripCartWhatsAppCopy(opts.reply);
  if (opts.step === "quote_sent") {
    const sent = await sendCartQuoteActionButtons({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
      body: cleanReply,
    });
    if (sent.ok) return;
  }
  if (
    opts.step === "terms_sent" &&
    opts.collected.checkoutUrl &&
    opts.collected.paymentMode &&
    opts.collected.amountDueNowRm != null &&
    opts.collected.remainingBalanceRm != null
  ) {
    await sendCustomerReply({
      to: opts.phone,
      from: opts.fromNumber,
      text: cleanReply,
      replyToWaId: opts.replyToWaId,
    });
    await sendCartPayCta({
      to: opts.phone,
      from: opts.fromNumber,
      body: buildCartPayCtaBody({
        paymentMode: opts.collected.paymentMode,
        amountDueNowRm: opts.collected.amountDueNowRm,
        remainingBalanceRm: opts.collected.remainingBalanceRm,
      }),
      checkoutUrl: opts.collected.checkoutUrl,
      paymentMode: opts.collected.paymentMode,
      replyToWaId: opts.replyToWaId,
    });
    return;
  }
  await sendCustomerReply({
    to: opts.phone,
    from: opts.fromNumber,
    text: cleanReply,
    replyToWaId: opts.replyToWaId,
  });
}

export async function handleCartClosingInbound(evt: CartInboundEvent): Promise<boolean> {
  try {
    const kind = inboundKind(evt);
    if (!kind) return false;
    const text = (evt.text || "").trim();
    if (kind === "text" && !text) return false;
    if (kind === "nfm_reply" && !evt.nfmReplyJson) return false;
    if (kind === "button_reply" && !evt.buttonReplyId && !evt.buttonReplyTitle) return false;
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

    if (thread.aiPaused) {
      console.log(`[cart-closing] AI paused for ${phone}, waiting for human`);
      return true;
    }

    if (!(await isCartWindowOpen(phone))) {
      console.warn(`[cart-closing] 24h window closed for ${phone}`);
      return true;
    }

    const claimedInbound = await claimCartInboundMessage({
      threadId: thread.id,
      waMessageId: evt.waMessageId,
    });
    if (!claimedInbound) {
      console.log(`[cart-closing] skip duplicate inbound ${evt.waMessageId ?? ""}`);
      return true;
    }
    const claimedThread =
      (await prisma.cartBookingThread.findUnique({ where: { id: thread.id } })) ?? thread;

    // Structured WhatsApp events advance the approved flow. The agent owns
    // these transitions; it does not rewrite the mockup messages.
    if (kind === "nfm_reply") {
      const handled = await handleCartBookingFlowReply({
        threadId: thread.id,
        phone,
        fromNumber: evt.toNumber,
        previousCollected: claimedThread.collected,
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

    if (kind === "button_reply") {
      const handled = await handleCartClosingButton({
        threadId: thread.id,
        phone,
        fromNumber: evt.toNumber,
        previousCollected: claimedThread.collected,
        buttonId: evt.buttonReplyId,
        buttonTitle: evt.buttonReplyTitle,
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
        previousCollected: claimedThread.collected,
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

    // Every typed message goes to the agent. Nothing intercepts it as a venue,
    // a discount script, or a silent quote edit.
    const testMeta = readCartTestCollected(claimedThread.collected);
    const history = await loadHistory(
      phone,
      testMeta.testMode === true ? testMeta.testStartedAt : undefined,
    );
    const collected = {
      ...(customerFacingCollected(claimedThread.collected) as Collected),
      ...readCollectedCartDetails(claimedThread.collected),
    };
    const bookingStatus = await latestBookingStatus(phone);
    let step = cartClosingStep({ collected, bookingStatus });

    if (step === "greeting") {
      const claimedFirstReply = await claimCartCollectedFlag({
        threadId: claimedThread.id,
        flag: "firstReplySent",
      });
      if (!claimedFirstReply) return true;
      await sendCartFirstEnquiry({
        to: phone,
        from: evt.toNumber,
        replyToWaId: evt.waMessageId,
      });
      collected.firstReplySent = true;
      step = "form";
      if (isSimpleCartOpener(text)) return true;
    }

    if (!agentEnabled()) {
      await bringBackToStep({
        step,
        phone,
        fromNumber: evt.toNumber,
        collected,
        reply: CART_CLOSING_FALLBACK_REPLY,
        replyToWaId: evt.waMessageId,
      });
      return true;
    }

    const tools: Anthropic.Tool[] = [
      {
        name: "get_booking_state",
        description:
          "Read the current step, saved booking details, and locked prices. Use this before answering a question.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "quote_price",
        description:
          "Read locked cart prices from the system. You cannot change these prices.",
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
        name: "send_greeting",
        description: "Send the approved greeting with the Get quotation button. Do not rewrite it.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "send_booking_flow",
        description:
          "Send or resend the Get quotation form. Use when the customer needs the form. Do not rewrite the greeting.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "send_quotation",
        description:
          "Send the approved quotation message. Use only when the customer asks to see the quotation again, or after a form submit that has not been quoted yet.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "update_quote",
        description:
          "Change cup count or cup size from a clear customer request, then send a fresh approved quotation. Prices stay locked.",
        input_schema: {
          type: "object",
          properties: {
            cups: { type: "number" },
            cupSize: { type: "string", enum: ["7oz", "13oz"] },
          },
        },
      },
      {
        name: "send_payment_step",
        description:
          "Send the approved Terms & Conditions and Pay button for the current booking. Do not rewrite the terms.",
        input_schema: { type: "object", properties: {} },
      },
    ];

    const messages: Anthropic.MessageParam[] = [
      {
        role: "user",
        content:
          `Current step: ${step}. ${cartClosingStepLabel(step)}\n` +
          `Saved details: ${JSON.stringify(collected)}\n` +
          `Latest customer message: ${text}\n\n` +
          history
            .map((m) => `${m.direction === "inbound" ? "Customer" : "Celsius"}: ${m.body ?? `[${m.type}]`}`)
            .join("\n"),
      },
    ];

    let reply = "";
    let sentApprovedStep = false;
    for (let i = 0; i < 4; i++) {
      const resp = await anthropic.messages.create({
        model: MODEL,
        max_tokens: 700,
        system: CART_CLOSING_SYSTEM,
        tools,
        messages,
      });

      const toolUses = resp.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      const texts = resp.content.filter((b): b is Anthropic.TextBlock => b.type === "text");
      if (texts.length) reply = texts.map((t) => t.text).join("\n").trim();

      if (!toolUses.length) break;

      messages.push({ role: "assistant", content: resp.content });
      const toolResults: Anthropic.ToolResultBlockParam[] = [];
      const latest = await prisma.cartBookingThread.findUnique({ where: { id: claimedThread.id } });
      const nextCollected = {
        ...collected,
        ...(customerFacingCollected(latest?.collected ?? claimedThread.collected) as Collected),
      };

      for (const tool of toolUses) {
        const input = (tool.input ?? {}) as Record<string, unknown>;
        let resultText = "";
        try {
          if (tool.name === "get_booking_state") {
            const status = await latestBookingStatus(phone);
            const current = cartClosingStep({ collected: nextCollected, bookingStatus: status });
            resultText = JSON.stringify({
              step: current,
              details: nextCollected,
              pricesLocked: true,
              discountsAllowed: false,
            });
          } else if (tool.name === "quote_price") {
            const cupSize = input.cupSize === "13oz" ? "13oz" : "7oz";
            const estimated = Number(input.cups);
            const eventDateRaw =
              (typeof input.eventDate === "string" && input.eventDate) || nextCollected.eventDate;
            const eventDate = parseCartEventDate(eventDateRaw);
            const branding = input.branding === true || nextCollected.branding === true;
            if (!Number.isFinite(estimated) || estimated < 1) {
              resultText = "Cup count must be at least 1.";
            } else {
              const quote = quoteCartBooking(cupSize, estimated, branding);
              resultText = eventDate
                ? formatCartQuote(quote, planCartPayment(cupSize, estimated, eventDate, new Date(), 0, branding))
                : formatCartQuote(quote);
            }
          } else if (tool.name === "send_greeting") {
            await sendCartFirstEnquiry({
              to: phone,
              from: evt.toNumber,
              replyToWaId: evt.waMessageId,
            });
            sentApprovedStep = true;
            resultText = "Approved greeting sent with Get quotation.";
          } else if (tool.name === "send_booking_flow") {
            if (!isCartBookingFlowConfigured()) {
              resultText =
                "WhatsApp cart booking Flow is not configured. Ask only for the event date and roughly how many cups.";
            } else {
              const sent = await sendCartBookingFlowMessage({
                to: phone,
                from: evt.toNumber,
                replyToWaId: evt.waMessageId,
                collected: nextCollected as Record<string, unknown>,
                adjust: nextCollected.quoteSent === true,
              });
              sentApprovedStep = sent.ok;
              resultText = sent.ok
                ? "Booking Flow sent with the Get quotation button."
                : sent.error || "Could not send the booking Flow.";
            }
          } else if (tool.name === "send_quotation") {
            if (!nextCollected.customerName || !nextCollected.eventDate || !nextCollected.cupSize || !nextCollected.cups) {
              resultText = "Cannot send the quotation yet. The Get quotation form is not complete.";
            } else {
              const quoted = await sendCartQuotationWithCheckout({
                threadId: claimedThread.id,
                phone,
                fromNumber: evt.toNumber,
                previousCollected: latest?.collected ?? claimedThread.collected,
                details: nextCollected,
                replyToWaId: evt.waMessageId,
              });
              sentApprovedStep = true;
              resultText = quoted.checkoutUrl
                ? "Approved quotation sent with the PDF, short quote, and Adjust and Proceed buttons."
                : quoted.reply || "Could not send the quotation.";
            }
          } else if (tool.name === "update_quote") {
            const edit = parseCartQuoteEdit(text);
            const cups = typeof input.cups === "number" ? input.cups : edit?.cups;
            const cupSize =
              input.cupSize === "13oz" || input.cupSize === "7oz"
                ? (input.cupSize as CartCupSize)
                : edit?.cupSize ?? nextCollected.cupSize;
            if (!nextCollected.customerName || !nextCollected.eventDate || !cupSize || !cups) {
              resultText = "Need a clear cup count or cup size, plus the saved booking details.";
            } else {
              const quoted = await sendCartQuotationWithCheckout({
                threadId: claimedThread.id,
                phone,
                fromNumber: evt.toNumber,
                previousCollected: latest?.collected ?? claimedThread.collected,
                details: {
                  ...nextCollected,
                  cups,
                  requestedCups: cups,
                  cupSize,
                  discountRm: 0,
                },
                replyToWaId: evt.waMessageId,
              });
              sentApprovedStep = true;
              resultText = quoted.checkoutUrl
                ? "Fresh approved quotation sent. Prices were recalculated by the system."
                : quoted.reply || "Could not send the updated quotation.";
            }
          } else if (tool.name === "send_payment_step") {
            if (cartBookingBlocksNewQuote(bookingStatus)) {
              resultText = CART_ALREADY_PAID_REPLY;
            } else if (step !== "quote_sent" && step !== "terms_sent") {
              resultText = "Payment comes after Proceed. Do not skip the quotation step.";
            } else {
              const paid = await sendCartProceedPayment({
                threadId: claimedThread.id,
                phone,
                fromNumber: evt.toNumber,
                previousCollected: latest?.collected ?? claimedThread.collected,
                replyToWaId: evt.waMessageId,
              });
              sentApprovedStep = true;
              resultText = paid.reply || "Approved Terms and Pay button sent.";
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

    if (sentApprovedStep && !reply) return true;
    if (!reply) reply = CART_CLOSING_FALLBACK_REPLY;

    const refreshed = await prisma.cartBookingThread.findUnique({ where: { id: claimedThread.id } });
    const latestCollected = {
      ...collected,
      ...(customerFacingCollected(refreshed?.collected ?? claimedThread.collected) as Collected),
    };
    const latestStep = cartClosingStep({
      collected: latestCollected,
      bookingStatus: await latestBookingStatus(phone),
    });
    await bringBackToStep({
      step: latestStep,
      phone,
      fromNumber: evt.toNumber,
      collected: latestCollected,
      reply,
      replyToWaId: evt.waMessageId,
    });
    return true;
  } catch (e) {
    console.error("[cart-closing] inbound failed:", e);
    return false;
  }
}
