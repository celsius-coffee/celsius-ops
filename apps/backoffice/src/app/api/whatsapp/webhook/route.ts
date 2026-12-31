/**
 * WhatsApp Cloud API webhook receiver.
 *
 * GET  — Meta's verification handshake. Echoes hub.challenge when hub.mode is
 *        "subscribe" and hub.verify_token matches WHATSAPP_VERIFY_TOKEN. Run
 *        once when you set the callback URL in the Meta app's WhatsApp config.
 * POST — inbound messages + delivery/read/failed statuses. Validated against
 *        X-Hub-Signature-256 (HMAC-SHA256 of the RAW body, keyed on the app
 *        secret). For now we log; routing inbound messages into a customer
 *        -service flow / auto-reply is the next extension point (see TODO).
 *
 * CSRF: /api/whatsapp/webhook is added to middleware.ts exemptPrefixes — Meta
 * calls carry no browser Origin header, only the HMAC signature.
 *
 * Callback URL to register in Meta:
 *   https://backoffice.celsiuscoffee.com/api/whatsapp/webhook
 */
import { NextRequest, NextResponse } from "next/server";
import { verifyWhatsAppSignature } from "@/lib/whatsapp";

// The internal assistant can run several tool rounds (DB reads + model calls)
// before the reply — don't let the platform default cut the function mid-loop.
// Meta re-deliveries are already tolerated via the atomic wamid dedupe.
export const maxDuration = 60;
import { storeWhatsAppMedia } from "@/lib/whatsapp-media";
import { recordInboundMessage } from "@/lib/whatsapp-store";
import { resolveWhatsAppSender } from "@/lib/whatsapp/identity";
import { recordCartDeliveryFailure } from "@/lib/cart-closing/delivery";
import { getSupabaseAdmin } from "@/lib/pickup/supabase";
import { handleOtpDeliveryStatus } from "@celsius/shared/src/otp-whatsapp-health";
import { routeInboundWhatsAppMessage } from "@/lib/whatsapp/route-inbound";

// GET — webhook verification handshake.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
  if (mode === "subscribe" && !!verifyToken && token === verifyToken) {
    // Meta expects the raw challenge string echoed back with 200.
    return new NextResponse(challenge ?? "", { status: 200 });
  }
  // Observability for webhook-setup debugging. Logs LENGTHS only, never the
  // token values: env_set/env_len reveal whether WHATSAPP_VERIFY_TOKEN reached
  // this deployment (env_len=0 ⇒ unset or wrong env-scope in Vercel), got_len is
  // what the caller sent. Distinguishes "env missing" from "value mismatch".
  console.warn(
    `[whatsapp:webhook] verify failed mode=${mode} token_match=${token === verifyToken} env_set=${!!verifyToken} env_len=${verifyToken?.length ?? 0} got_len=${token?.length ?? 0}`,
  );
  return new NextResponse("Forbidden", { status: 403 });
}

// POST — inbound events (messages + statuses).
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  if (!verifyWhatsAppSignature(rawBody, signature)) {
    // Reject silently. NEVER echo the expected signature — doing so would leak
    // it and let an attacker forge webhooks once WHATSAPP_APP_SECRET is set.
    console.warn(`[whatsapp:webhook] unauthorized sig_present=${!!signature}`);
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let payload: WhatsAppWebhookPayload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }

  // Meta delivers a batched envelope: entry[].changes[].value.{messages,statuses}
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value ?? {};
      const businessNumber = value.metadata?.display_phone_number ?? "";
      for (const incoming of value.messages ?? []) {
        const from = await resolveWhatsAppSender(incoming);
        if (!from) {
          console.error(`[whatsapp:webhook] message ${incoming.id} has no sender, skipped`);
          continue;
        }
        const msg = { ...incoming, from };
        const body =
          msg.text?.body ??
          msg.image?.caption ??
          msg.document?.caption ??
          (msg.type === "location"
            ? [msg.location?.name, msg.location?.address, msg.location?.latitude, msg.location?.longitude]
                .filter((v) => v != null && v !== "")
                .join(" ")
            : null) ??
          (msg.interactive?.type === "nfm_reply" ? msg.interactive.nfm_reply?.response_json ?? "[Flow submitted]" : null) ??
          (msg.interactive?.type === "button_reply"
            ? msg.interactive.button_reply?.title ?? msg.interactive.button_reply?.id ?? "[Button]"
            : null);
        console.log(
          `[whatsapp:webhook] inbound from=${msg.from} type=${msg.type} text=${JSON.stringify(body ?? `<${msg.type}>`)}`,
        );
        // For image/document messages, fetch the media bytes once and persist them
        // to Supabase Storage so the inbox can open the attachment (the Cloud API
        // media id alone is useless — the download URL is short-lived + token-gated).
        // storeWhatsAppMedia never throws and returns null on any failure, so this
        // can't block the 200 to Meta.
        const mediaUrl =
          msg.type === "image" || msg.type === "document"
            ? await storeWhatsAppMedia(msg.image?.id ?? msg.document?.id ?? null)
            : null;
        // 1) Persist for the supplier-chat monitor/inbox (Option 1). Best-effort —
        // recordInboundMessage never throws, so it never blocks the 200 to Meta.
        // supplierId is matched by phone inside. Returns false on a Meta re-delivery
        // (duplicate wamid) — atomic via the @unique — so we run the agent exactly once.
        const isNewInbound = await recordInboundMessage({
          waMessageId: msg.id,
          fromNumber: msg.from,
          toNumber: businessNumber,
          type: msg.type,
          body,
          mediaUrl,
          timestamp: msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : undefined,
          raw: incoming,
        });
        await routeInboundWhatsAppMessage({
          msg,
          businessNumber,
          mediaUrl,
          isNewInbound,
          body,
        });
      }
      for (const status of value.statuses ?? []) {
        console.log(
          `[whatsapp:webhook] status id=${status.id} status=${status.status} recipient=${status.recipient_id ?? "?"}`,
        );
        await handleOtpDeliveryStatus(getSupabaseAdmin, status);
        if (status.status === "failed") {
          const error = status.errors?.[0];
          await recordCartDeliveryFailure(status.id, error?.message ?? error?.title);
        }
      }
    }
  }

  // Always 200 fast so Meta doesn't retry. Heavy work should be fire-and-forget.
  return NextResponse.json({ received: true });
}

// Minimal shapes for the fields we read. Full schema: Cloud API webhook docs.
interface WhatsAppWebhookPayload {
  object?: string;
  entry?: Array<{
    id?: string;
    changes?: Array<{
      field?: string;
      value?: {
        messaging_product?: string;
        metadata?: { display_phone_number?: string; phone_number_id?: string };
        messages?: Array<{
          from?: string;
          from_user_id?: string;
          id: string;
          timestamp?: string;
          type: string;
          text?: { body?: string };
          image?: { id?: string; caption?: string; mime_type?: string };
          document?: { id?: string; caption?: string; filename?: string; mime_type?: string };
          location?: { latitude?: number; longitude?: number; name?: string; address?: string };
          interactive?: {
            type?: string;
            nfm_reply?: { name?: string; body?: string; response_json?: string };
            button_reply?: { id?: string; title?: string };
          };
        }>;
        statuses?: Array<{
          id: string;
          status: string;
          recipient_id?: string;
          biz_opaque_callback_data?: string;
          errors?: Array<{ code?: number; title?: string; message?: string }>;
        }>;
      };
    }>;
  }>;
}
