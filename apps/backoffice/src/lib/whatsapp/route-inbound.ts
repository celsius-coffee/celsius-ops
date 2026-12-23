/**
 * Per-message WhatsApp inbound routing. Extracted from the webhook so the
 * cart-closing test-mode gate and the customer vs ops split can be unit tested.
 */
import { handleInboundAck } from "@/lib/ops-pulse/inbound";
import { handleReminderAck } from "@/lib/ops-reminders";
import { handleInstructionAck } from "@/lib/ops-instructions";
import { handleOutletDeliveryReply } from "@/lib/inventory/exec/outlet-delivery-check";
import { handleInternalInbound } from "@/lib/ops-intake";
import { handleStaffInbound } from "@/lib/hr/agent/staff-assistant";
import { handleHrConfirmReply } from "@/lib/hr/agent/pending";
import { handleStaffLoopReply } from "@/lib/hr/pt-loop/inbound";
import { handleSupplierMessage } from "@/lib/inventory/agents/supplier-chat-agent";
import { sendPendingPurchaseOrders } from "@/lib/inventory/procurement-po-send";
import { captureSupplierDocument } from "@/lib/inventory/agents/invoice-capture";
import { handlePromoOptOut } from "@/lib/loyalty/promo-opt-out";
import { handleCartClosingInbound, handleCartUnreadableInbound } from "@/lib/cart-closing/agent";
import {
  findCartTestOperator,
  isCartTestModeActive,
  parseCartTestCommand,
  startCartTestMode,
  stopCartTestMode,
} from "@/lib/cart-closing/test-mode";

export interface InboundWhatsAppMessage {
  from: string;
  id: string;
  timestamp?: string;
  type: string;
  text?: { body?: string };
  image?: { id?: string; caption?: string; mime_type?: string };
  document?: { id?: string; caption?: string; filename?: string; mime_type?: string };
  location?: {
    latitude?: number;
    longitude?: number;
    name?: string;
    address?: string;
  };
  interactive?: {
    type?: string;
    nfm_reply?: { name?: string; body?: string; response_json?: string };
    button_reply?: { id?: string; title?: string };
  };
}

export function cartInboundTextFromMessage(msg: InboundWhatsAppMessage, body: string | null): string {
  if (body) return body;
  if (msg.type === "location") {
    const pin = msg.location;
    return [pin?.name, pin?.address, pin?.latitude, pin?.longitude].filter((v) => v != null && v !== "").join(" ");
  }
  if (msg.interactive?.type === "nfm_reply") {
    return msg.interactive.nfm_reply?.response_json || "[Flow submitted]";
  }
  if (msg.interactive?.type === "button_reply") {
    return msg.interactive.button_reply?.title || msg.interactive.button_reply?.id || "[Button]";
  }
  return "";
}

const CART_UNREADABLE_TYPES = ["audio", "image", "video", "document"];

function isCartClosingInboundType(type: string, msg: InboundWhatsAppMessage): boolean {
  if (type === "text") return true;
  if (type === "location") return true;
  if (type === "interactive" && msg.interactive?.type === "nfm_reply") return true;
  if (type === "interactive" && msg.interactive?.type === "button_reply") return true;
  return false;
}

async function routeCartClosingMessage(opts: {
  msg: InboundWhatsAppMessage;
  businessNumber: string;
  body: string | null;
}): Promise<void> {
  const { msg, businessNumber, body } = opts;
  if (CART_UNREADABLE_TYPES.includes(msg.type)) {
    await handleCartUnreadableInbound({
      fromNumber: msg.from,
      toNumber: businessNumber,
      type: msg.type,
      waMessageId: msg.id,
    });
    return;
  }
  if (!isCartClosingInboundType(msg.type, msg)) return;
  await handleCartClosingInbound({
    fromNumber: msg.from,
    toNumber: businessNumber,
    text: cartInboundTextFromMessage(msg, body),
    waMessageId: msg.id,
    type: msg.type,
    nfmReplyJson: msg.interactive?.nfm_reply?.response_json ?? null,
    buttonReplyId: msg.interactive?.button_reply?.id ?? null,
    buttonReplyTitle: msg.interactive?.button_reply?.title ?? null,
    location: msg.location ?? null,
  });
}

export async function handleCartClosingTestInbound(opts: {
  fromNumber: string;
  toNumber: string;
  text: string | null;
  waMessageId: string;
  type: string;
  msg?: InboundWhatsAppMessage;
}): Promise<boolean> {
  const operator = await findCartTestOperator(opts.fromNumber);
  if (!operator) return false;

  const command = opts.type === "text" ? parseCartTestCommand(opts.text) : null;
  if (command === "start") {
    await startCartTestMode({
      fromNumber: opts.fromNumber,
      toNumber: opts.toNumber,
      waMessageId: opts.waMessageId,
    });
    console.log(`[cart-closing:test] ON from=${opts.fromNumber} role=${operator.role}`);
    return true;
  }

  const active = await isCartTestModeActive(opts.fromNumber);
  if (!active) return false;

  if (command === "exit") {
    await stopCartTestMode({
      fromNumber: opts.fromNumber,
      toNumber: opts.toNumber,
      waMessageId: opts.waMessageId,
    });
    console.log(`[cart-closing:test] OFF from=${opts.fromNumber} role=${operator.role}`);
    return true;
  }

  if (
    opts.msg &&
    (isCartClosingInboundType(opts.type, opts.msg) || CART_UNREADABLE_TYPES.includes(opts.type))
  ) {
    await routeCartClosingMessage({
      msg: opts.msg,
      businessNumber: opts.toNumber,
      body: opts.text,
    });
  } else if (opts.type === "text") {
    await handleCartClosingInbound({
      fromNumber: opts.fromNumber,
      toNumber: opts.toNumber,
      text: opts.text ?? "",
      waMessageId: opts.waMessageId,
      type: opts.type,
    });
  }
  console.log(`[cart-closing:test] routed customer pipeline from=${opts.fromNumber} type=${opts.type}`);
  return true;
}

export async function routeInboundWhatsAppMessage(opts: {
  msg: InboundWhatsAppMessage;
  businessNumber: string;
  mediaUrl: string | null;
  isNewInbound: boolean;
  body: string | null;
}): Promise<void> {
  const { msg, businessNumber, mediaUrl, isNewInbound, body } = opts;

  // Internal owner/admin cart-closing test mode. Runs before ops acks and
  // ops-intake so /test, short greetings, and /ops never file as internal ops.
  if (isNewInbound) {
    try {
      const consumedByCartTest = await handleCartClosingTestInbound({
        fromNumber: msg.from,
        toNumber: businessNumber,
        text: body,
        waMessageId: msg.id,
        type: msg.type,
        msg,
      });
      if (consumedByCartTest) return;
    } catch (err) {
      console.error("[cart-closing:test] inbound failed:", err);
    }
  }

  let consumedByAck = false;
  try {
    const reply = msg.text?.body ?? "";
    const [alertAck, reminderAck, instructionAck, outletReply] = await Promise.all([
      handleInboundAck(msg.from, reply).catch((e) => {
        console.error("[ops-pulse] alert ack failed:", e);
        return null;
      }),
      handleReminderAck(msg.from, reply).catch((e) => {
        console.error("[ops-reminders] ack failed:", e);
        return null;
      }),
      handleInstructionAck(msg.from, reply).catch((e) => {
        console.error("[ops-instructions] ack failed:", e);
        return null;
      }),
      handleOutletDeliveryReply(msg.from, reply).catch((e) => {
        console.error("[outlet-confirm] reply failed:", e);
        return null;
      }),
    ]);
    if (alertAck?.resolved || reminderAck?.completed || instructionAck?.acked || outletReply) {
      consumedByAck = true;
      console.log(
        `[ops-workspace] ack from=${msg.from} alerts=${alertAck?.resolved ?? 0} reminders=${reminderAck?.completed ?? 0} instructions=${instructionAck?.acked ?? 0}${outletReply ? ` outletDelivery=${outletReply.result}` : ""}`,
      );
    }
  } catch (err) {
    console.error("[ops-workspace] inbound ack failed:", err);
  }

  let consumedByHrConfirm = false;
  if (isNewInbound && msg.type === "text") {
    consumedByHrConfirm = await handleHrConfirmReply(msg.from, body);
  }
  let fromInternal = false;
  if (isNewInbound && !consumedByHrConfirm) {
    const intake = await handleInternalInbound({
      fromNumber: msg.from,
      text: body,
      mediaUrl,
      waMessageId: msg.id,
      type: msg.type,
      consumedByAck,
    });
    fromInternal = intake.internal;
  }

  let consumedByLoop = false;
  if (isNewInbound && !consumedByHrConfirm && !fromInternal && msg.type === "text") {
    try {
      consumedByLoop = await handleStaffLoopReply(msg.from, body);
    } catch (err) {
      console.error("[pt-loop] inbound failed:", err);
    }
  }

  let fromStaff = false;
  if (isNewInbound && !consumedByHrConfirm && !fromInternal && !consumedByAck && !consumedByLoop) {
    const staffRes = await handleStaffInbound({
      fromNumber: msg.from,
      text: body,
      waMessageId: msg.id,
      type: msg.type,
      mediaUrl,
    });
    fromStaff = staffRes.handled;
  }

  // A customer sending exactly "STOP" is leaving promotional SMS. Handled after
  // the owner/staff flows (where "stop" can be an answer to something else) and
  // before the supplier and cart agents, which would try to chat about it.
  if (isNewInbound && !consumedByHrConfirm && !fromInternal && !consumedByLoop && !fromStaff && msg.type === "text") {
    try {
      if (await handlePromoOptOut(msg.from, body)) return;
    } catch (err) {
      console.error("[promo-opt-out] failed:", err);
    }
  }

  let agentCapturedInvoice = false;
  if (
    isNewInbound &&
    !consumedByHrConfirm &&
    !fromInternal &&
    !consumedByLoop &&
    !fromStaff &&
    (msg.type === "text" || msg.type === "document" || msg.type === "image")
  ) {
    const agentRes = await handleSupplierMessage({
      fromNumber: msg.from,
      toNumber: businessNumber,
      text: body ?? "",
      waMessageId: msg.id,
      type: msg.type,
      mediaId: msg.document?.id ?? msg.image?.id ?? null,
    });
    agentCapturedInvoice = !!agentRes?.invoiceCaptured;
  }

  if (
    isNewInbound &&
    !fromInternal &&
    !fromStaff &&
    (msg.type === "document" || msg.type === "image") &&
    !agentCapturedInvoice
  ) {
    await captureSupplierDocument({
      fromNumber: msg.from,
      type: msg.type,
      mediaId: msg.document?.id ?? msg.image?.id ?? null,
    });
  }

  if (isNewInbound && !fromInternal && !fromStaff) {
    await sendPendingPurchaseOrders(msg.from);
  }

  if (
    isNewInbound &&
    !consumedByHrConfirm &&
    !fromInternal &&
    !consumedByLoop &&
    !fromStaff &&
    !agentCapturedInvoice &&
    (isCartClosingInboundType(msg.type, msg) || CART_UNREADABLE_TYPES.includes(msg.type))
  ) {
    await routeCartClosingMessage({ msg, businessNumber, body });
  }
}
