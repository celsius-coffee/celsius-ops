/**
 * WhatsApp coffee-cart closing agent.
 *
 * One agent owns the conversation. Form submissions and button taps advance
 * the approved mockup steps. Every typed message comes here: the agent
 * answers, then brings the customer back to the current step. Fixed step
 * messages are sent by tools and are never rewritten.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { Prisma } from "@celsius/db";
import { prisma } from "@/lib/prisma";
import { recordOutboundMessage } from "@/lib/whatsapp-store";
import {
  CART_ALREADY_PAID_REPLY,
  CART_FLOW_DRINK_OPTIONS,
  cartBookingBlocksNewQuote,
  cartStartTimeIdFromEventTime,
  formatCartVenueText,
  mytYmd,
  describeWhatsAppSendError,
  formatCartQuote,
  isCartBookingFlowConfigured,
  isSimpleCartOpener,
  parseCartEventDate,
  parseCartQuoteEdit,
  planCartPayment,
  quoteCartBooking,
  cartOatMilkCupsFromNotes,
  withCartMenuNotes,
  sendWhatsAppCloudText,
  stripCartWhatsAppCopy,
  isWhatsAppUserId,
  type CartCupSize,
  type CartVenuePin,
} from "@celsius/shared";
import {
  customerFacingCollected,
  preserveCartTestFlags,
  readCartTestCollected,
} from "./test-mode";
import { CART_CLOSING_SYSTEM } from "./prompt";
import { lessonsPrompt, readCartLessons } from "@celsius/agents/src/cart-closer/lessons";
import { canonicalPhone, isCartWindowOpen } from "./window";
import {
  sendCartBookingFlowMessage,
  sendCartPayCta,
  sendCartQuoteActionButtons,
} from "./interactive";
import {
  CART_HANDOFF_REPLY,
  CART_UNREADABLE_REPLY,
  handOffCartThread,
} from "./handoff";
import {
  cartCheckoutIsFresh,
  handleCartBookingFlowReply,
  handleCartBookingLocationPin,
  handleCartClosingButton,
  readCollectedCartDetails,
  sendCartProceedPayment,
  sendCartQuotationWithCheckout,
  type CollectedCartDetails,
} from "./flow-inbound";
import { flagUndeliveredCartReply } from "./delivery";
import { sendCartFirstEnquiry } from "./first-reply";
import { saveCartMenu } from "./menu";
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

const ALREADY_SENT_NOTE =
  "The customer already has this message with its buttons. If they also asked something it does not answer, reply with that answer only. Otherwise reply with exactly DONE.";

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

/**
 * Details the customer typed in chat, kept to pre-fill the Get quotation form.
 * Cup size and count stay on the form: only a submitted form is quoted.
 */
export function cartFormDetailsFromChat(input: Record<string, unknown>, now: Date = new Date()): Partial<Collected> {
  const str = (key: string) => (typeof input[key] === "string" ? (input[key] as string).trim() : "");
  const details: Partial<Collected> = {};
  const name = str("customerName").slice(0, 80);
  if (name) details.customerName = name;
  const date = parseCartEventDate(str("eventDate"), now);
  if (date && date >= mytYmd(now)) details.eventDate = date;
  const start = cartStartTimeIdFromEventTime(str("startTime"));
  if (start) details.startTime = start;
  const venue = str("venue") ? formatCartVenueText(str("venue")) : "";
  if (venue) details.location = venue;
  return details;
}

/** The approved prompt, then what earlier chats taught. A failed read never stops a reply. */
async function systemPrompt(): Promise<string> {
  const learned = await readCartLessons(prisma).then(lessonsPrompt).catch((e) => {
    console.error("[cart-closing] lessons not read:", e instanceof Error ? e.message : e);
    return "";
  });
  return learned ? `${CART_CLOSING_SYSTEM}\n\n${learned}` : CART_CLOSING_SYSTEM;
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
  threadId: string;
  phone: string;
  fromNumber: string;
  collected: Collected;
  reply: string;
  replyToWaId?: string;
}): Promise<void> {
  const cleanReply = stripCartWhatsAppCopy(opts.reply);
  // Before the quotation, every answer carries the form, filled in with
  // whatever the customer has already typed.
  if (opts.step === "form" && isCartBookingFlowConfigured()) {
    const sent = await sendCartBookingFlowMessage({
      to: opts.phone,
      from: opts.fromNumber,
      replyToWaId: opts.replyToWaId,
      body: cleanReply,
      collected: opts.collected as Record<string, unknown>,
    });
    if (sent.ok) return;
  }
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
    if (!cartCheckoutIsFresh(opts.collected)) {
      await sendCustomerReply({
        to: opts.phone,
        from: opts.fromNumber,
        text: cleanReply,
        replyToWaId: opts.replyToWaId,
      });
      const thread = await prisma.cartBookingThread.findUnique({ where: { id: opts.threadId } });
      const paid = await sendCartProceedPayment({
        threadId: opts.threadId,
        phone: opts.phone,
        fromNumber: opts.fromNumber,
        previousCollected: thread?.collected ?? opts.collected,
        replyToWaId: opts.replyToWaId,
      });
      if (paid.reply) {
        await sendCustomerReply({
          to: opts.phone,
          from: opts.fromNumber,
          text: paid.reply,
          replyToWaId: opts.replyToWaId,
        });
      }
      return;
    }
    // They already have the full terms, so the answer carries only the button.
    const sent = await sendCartPayCta({
      to: opts.phone,
      from: opts.fromNumber,
      body: cleanReply,
      checkoutUrl: opts.collected.checkoutUrl,
      paymentMode: opts.collected.paymentMode,
      replyToWaId: opts.replyToWaId,
    });
    if (sent.ok) return;
  }
  await sendCustomerReply({
    to: opts.phone,
    from: opts.fromNumber,
    text: cleanReply,
    replyToWaId: opts.replyToWaId,
  });
}

/**
 * Voice notes, photos and files in a cart chat. The agent cannot read them, so
 * a person is told. Only for chats already open as a cart enquiry: anything
 * else (a supplier's invoice photo) is not ours.
 */
export async function handleCartUnreadableInbound(evt: {
  fromNumber: string;
  toNumber: string;
  type: string;
  waMessageId?: string;
}): Promise<boolean> {
  try {
    const phone = canonicalPhone(evt.fromNumber);
    const thread = await prisma.cartBookingThread.findUnique({ where: { phone } });
    if (!thread || thread.status === "closed" || thread.aiPaused) return false;
    if (customerFacingCollected(thread.collected).firstReplySent !== true) return false;
    if (!(await claimCartInboundMessage({ threadId: thread.id, waMessageId: evt.waMessageId }))) return true;
    await handOffCartThread({
      threadId: thread.id,
      reason: `They sent a ${evt.type === "audio" ? "voice note" : evt.type} the AI cannot read.`,
    });
    await sendCustomerReply({
      to: phone,
      from: evt.toNumber,
      text: CART_UNREADABLE_REPLY,
      replyToWaId: evt.waMessageId,
    });
    return true;
  } catch (e) {
    console.error("[cart-closing] unreadable inbound failed:", e instanceof Error ? e.message : e);
    return false;
  }
}

export async function handleCartClosingInbound(evt: CartInboundEvent): Promise<boolean> {
  const startedAt = new Date();
  const handled = await answerCartInbound(evt);
  if (handled) await flagUndeliveredCartReply(canonicalPhone(evt.fromNumber), startedAt);
  return handled;
}

async function answerCartInbound(evt: CartInboundEvent): Promise<boolean> {
  try {
    const kind = inboundKind(evt);
    if (!kind) return false;
    const text = (evt.text || "").trim();
    if (kind === "text" && !text) return false;
    if (kind === "nfm_reply" && !evt.nfmReplyJson) return false;
    if (kind === "button_reply" && !evt.buttonReplyId && !evt.buttonReplyTitle) return false;
    if (kind === "location" && !evt.location) return false;

    const phone = canonicalPhone(evt.fromNumber);
    // An empty key would put different customers in one chat.
    if (!phone) {
      console.error(`[cart-closing] no sender on ${evt.waMessageId ?? "message"}`);
      return false;
    }
    const tail = phone.slice(-8);
    const suppliers = await prisma.supplier.findMany({
      where: { phone: { not: null } },
      select: { phone: true },
    });
    const isSupplier = !isWhatsAppUserId(phone) && suppliers.some((s) => {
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

    let greetedNow = false;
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
      greetedNow = true;
      if (isSimpleCartOpener(text)) return true;
    }

    // AI replies are switched off: a person answers from the inbox.
    if (!agentEnabled()) {
      await handOffCartThread({
        threadId: claimedThread.id,
        reason: `AI replies are off. They wrote: "${text.slice(0, 200)}"`,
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
            oatMilkCups: { type: "number", description: "Cups made with oat milk" },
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
        name: "save_form_details",
        description:
          "Save the name, date, start time or venue the customer typed, so the team can see them. The Get quotation form opens with only the name and venue filled in; the customer picks the date and time there. Pass only what they clearly stated. Never pass a question as the venue. Your reply is then sent with the Get quotation button.",
        input_schema: {
          type: "object",
          properties: {
            customerName: { type: "string" },
            eventDate: { type: "string", description: "YYYY-MM-DD" },
            startTime: { type: "string", description: "24-hour HH:MM, on the hour or half hour" },
            venue: { type: "string" },
          },
        },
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
          "Change cup count, cup size or the number of oat milk cups from a clear customer request, then send a fresh approved quotation. Prices stay locked.",
        input_schema: {
          type: "object",
          properties: {
            cups: { type: "number" },
            cupSize: { type: "string", enum: ["7oz", "13oz"] },
            oatMilkCups: { type: "number", description: "How many of the cups use oat milk. 0 removes it." },
          },
        },
      },
      {
        name: "save_menu",
        description:
          "Save the drinks and the number of oat milk cups the customer chose in chat. Works at every step, also after the deposit. Oat milk is +RM 1 per oat milk cup, so pass oatMilkCups only when they gave a clear number.",
        input_schema: {
          type: "object",
          properties: {
            drinks: {
              type: "array",
              description: "The full list of drinks they want, replacing any earlier choice.",
              items: { type: "string", enum: CART_FLOW_DRINK_OPTIONS.map((d) => d.title) },
            },
            oatMilkCups: { type: "number", description: "Total cups made with oat milk. 0 removes it." },
          },
        },
      },
      {
        name: "send_payment_step",
        description:
          "Send the approved Terms & Conditions and Pay button for the current booking. Do not rewrite the terms.",
        input_schema: { type: "object", properties: {} },
      },
      {
        name: "ask_teammate",
        description:
          "Hand the chat to a person when you cannot answer from the official cart facts, or the customer asks for a person, a change to a paid booking, a refund, or a complaint. Then tell the customer a teammate will reply here.",
        input_schema: {
          type: "object",
          properties: {
            question: { type: "string", description: "What the person needs to answer, in one English sentence." },
          },
          required: ["question"],
        },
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

    const system = await systemPrompt();
    let reply = "";
    let sentApprovedStep = false;
    let handoffReason = "";
    let savedFormDetails = false;
    for (let i = 0; i < 4; i++) {
      let resp: Anthropic.Message;
      try {
        resp = await anthropic.messages.create({
          model: MODEL,
          max_tokens: 700,
          system,
          tools,
          messages,
        });
      } catch (e) {
        console.error("[cart-closing] model call failed:", e instanceof Error ? e.message : e);
        break;
      }

      const toolUses = resp.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      const texts = resp.content.filter((b): b is Anthropic.TextBlock => b.type === "text");
      // Text beside a tool call is only a lead-in; the answer is the turn with no tools.
      if (!toolUses.length) {
        reply = texts.map((t) => t.text).join("\n").trim();
        break;
      }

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
            const oatMilkCups =
              typeof input.oatMilkCups === "number"
                ? input.oatMilkCups
                : cartOatMilkCupsFromNotes(nextCollected.packageNotes);
            if (!Number.isFinite(estimated) || estimated < 1) {
              resultText = "Cup count must be at least 1.";
            } else {
              const quote = quoteCartBooking(cupSize, estimated, branding, oatMilkCups);
              resultText = eventDate
                ? formatCartQuote(quote, planCartPayment(cupSize, estimated, eventDate, new Date(), 0, branding, oatMilkCups))
                : formatCartQuote(quote);
            }
          } else if (tool.name === "send_greeting") {
            await sendCartFirstEnquiry({
              to: phone,
              from: evt.toNumber,
              replyToWaId: evt.waMessageId,
            });
            sentApprovedStep = true;
            resultText = `Approved greeting sent with Get quotation. ${ALREADY_SENT_NOTE}`;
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
              if (sent.ok) sentApprovedStep = true;
              resultText = sent.ok
                ? `Booking Flow sent with the Get quotation button. ${ALREADY_SENT_NOTE}`
                : sent.error || "Could not send the booking Flow.";
            }
          } else if (tool.name === "save_form_details") {
            const details = cartFormDetailsFromChat(input);
            if (step !== "form") {
              resultText = "The form is already submitted. For a change of date, time or venue, invite them to tap Adjust.";
            } else if (!Object.keys(details).length) {
              resultText = "Nothing saved. The date must be a real future date and the time must be HH:MM.";
            } else {
              await prisma.cartBookingThread.update({
                where: { id: claimedThread.id },
                data: {
                  collected: preserveCartTestFlags(latest?.collected ?? claimedThread.collected, {
                    ...nextCollected,
                    ...details,
                  }) as Prisma.InputJsonValue,
                  ...(details.customerName ? { customerName: details.customerName } : {}),
                },
              });
              Object.assign(nextCollected, details);
              savedFormDetails = true;
              resultText = `Saved for the form: ${JSON.stringify(details)}. Do not call send_booking_flow: your reply carries the button. Ask them to tap Get quotation and pick the date, time and cups. Only the name and venue open filled in.`;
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
              if (!quoted.reply) sentApprovedStep = true;
              resultText = quoted.reply
                ? `Not sent. Tell the customer: ${quoted.reply}`
                : `Approved quotation sent with Adjust and Proceed buttons. ${ALREADY_SENT_NOTE}`;
            }
          } else if (tool.name === "update_quote") {
            const edit = parseCartQuoteEdit(text);
            const oatMilkCups = typeof input.oatMilkCups === "number" ? Math.max(0, input.oatMilkCups) : null;
            // "50 cups oat milk" is not a change to the cup count.
            const cups =
              typeof input.cups === "number"
                ? input.cups
                : oatMilkCups != null
                  ? nextCollected.requestedCups ?? nextCollected.cups
                  : edit?.cups;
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
                  ...(oatMilkCups != null
                    ? { packageNotes: withCartMenuNotes(nextCollected.packageNotes, { oatMilkCups }) }
                    : {}),
                  discountRm: 0,
                },
                replyToWaId: evt.waMessageId,
              });
              if (!quoted.reply) sentApprovedStep = true;
              resultText = quoted.reply
                ? `Not sent. Tell the customer: ${quoted.reply}`
                : `Fresh approved quotation sent. Prices were recalculated by the system. ${ALREADY_SENT_NOTE}`;
            }
          } else if (tool.name === "save_menu") {
            const saved = await saveCartMenu({
              threadId: claimedThread.id,
              phone,
              collected: nextCollected,
              previousCollected: latest?.collected ?? claimedThread.collected,
              drinks: input.drinks,
              oatMilkCups: input.oatMilkCups,
            });
            resultText = saved.text;
            if (saved.handoffReason) handoffReason = saved.handoffReason;
            if (saved.packageNotes) nextCollected.packageNotes = saved.packageNotes;
            if (saved.requote) {
              const quoted = await sendCartQuotationWithCheckout({
                threadId: claimedThread.id,
                phone,
                fromNumber: evt.toNumber,
                previousCollected: latest?.collected ?? claimedThread.collected,
                details: nextCollected,
                replyToWaId: evt.waMessageId,
              });
              if (!quoted.reply) sentApprovedStep = true;
              resultText = quoted.reply
                ? `Saved, but not sent. Tell the customer: ${quoted.reply}`
                : `Saved, and a fresh approved quotation with the new total was sent. ${ALREADY_SENT_NOTE}`;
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
              if (!paid.reply) sentApprovedStep = true;
              resultText = paid.reply
                ? `Not sent. Tell the customer: ${paid.reply}`
                : `Approved Terms and Pay button sent. ${ALREADY_SENT_NOTE}`;
            }
          } else if (tool.name === "ask_teammate") {
            const question = typeof input.question === "string" ? input.question.trim() : "";
            handoffReason = question || `They wrote: "${text.slice(0, 200)}"`;
            resultText = "A teammate has been asked. Tell the customer a teammate will reply here.";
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

    if (reply.replace(/[^a-z]/gi, "").toUpperCase() === "DONE") {
      if (sentApprovedStep) reply = "";
      else reply = CART_HANDOFF_REPLY;
    }
    if (!reply && !sentApprovedStep) reply = CART_HANDOFF_REPLY;
    if (reply === CART_HANDOFF_REPLY && !handoffReason) {
      handoffReason = `The AI could not answer. They wrote: "${text.slice(0, 200)}"`;
    }
    if (handoffReason) await handOffCartThread({ threadId: claimedThread.id, reason: handoffReason });
    if (!reply) return true;

    // The step's buttons are already the last thing sent (or a person is taking
    // over), so the answer goes out as plain text instead of repeating them.
    const greetingHasTheForm = greetedNow && !savedFormDetails;
    if (sentApprovedStep || handoffReason || greetingHasTheForm) {
      await sendCustomerReply({
        to: phone,
        from: evt.toNumber,
        text: reply,
        replyToWaId: evt.waMessageId,
      });
      return true;
    }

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
      threadId: claimedThread.id,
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
