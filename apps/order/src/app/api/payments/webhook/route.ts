import { NextRequest, NextResponse } from "next/server";
import { validateWebhookSignature } from "@/lib/revenue-monster/client";
import { reconcileRmOrder } from "@/lib/revenue-monster/reconcile";
import { parseRmCallback, secondsSincePaid } from "@/lib/revenue-monster/callback";

/**
 * Revenue Monster webhook (FPX, ewallet, card-via-RM).
 *
 * This handler treats the callback as a HINT, not as the source of truth.
 * RM Direct-mode webhook delivery is best-effort and its signature has
 * been bouncing legitimate callbacks — so trusting the payload's claimed
 * `status` (and dropping the event when the signature won't verify) used
 * to strand paid orders as `pending` until the 5-min reconcile cron.
 *
 * Instead we resolve the order and call reconcileRmOrder(), which asks
 * RM's Query Payment Checkout endpoint directly and settles the order on
 * RM's authoritative answer. Consequences:
 *   • A dropped / signature-failed webhook no longer strands a payment —
 *     any trigger (this, the ?payment=done redirect, the poll, the cron)
 *     settles it from RM's truth.
 *   • A spoofed webhook can't mark an order paid — RM still reports the
 *     real status, so we never trust attacker-supplied "SUCCESS".
 * Signature verification is kept for observability/anti-abuse only; it no
 * longer gates settlement.
 */
export async function POST(request: NextRequest) {
  const receivedAt = Date.now();
  try {
    const body      = await request.json();
    const nonce     = request.headers.get("x-nonce-str")  || "";
    const timestamp = request.headers.get("x-timestamp")  || "";
    const signature = request.headers.get("x-signature")  || "";
    const url       = request.nextUrl.toString();

    // Verify for observability/anti-abuse only — do NOT gate settlement on
    // it. A bouncing signature must not strand a real payment; reconcile
    // re-verifies against RM regardless, so an unverifiable (or spoofed)
    // callback can never mark an unpaid order paid.
    const isValid = validateWebhookSignature("POST", url, nonce, timestamp, body, signature);
    if (!isValid) {
      console.warn("[rm webhook] signature did not verify — treating callback as a re-query trigger only");
    }

    // Our order sits under data.order; data.referenceId is RM's own number.
    const callback = parseRmCallback(body);

    // Authoritative settle: ignore the payload's claimed status and ask RM
    // directly. Awaited so the order flips (and the kitchen docket fires via
    // Realtime) before we ack; the loyalty push is deferred inside reconcile.
    //
    // The transactionId rides along as a HINT only: the stored checkout id
    // is the latest attempt, but the paying attempt can be an earlier one
    // (C-9782 — the FPX payment rode the first hosted session after a retry
    // had overwritten payment_checkout_id). Reconcile re-verifies the
    // transaction against RM and matches it to the order before settling,
    // so a spoofed transactionId can't mark an unpaid order paid.
    const result = callback.target
      ? await reconcileRmOrder({
          ...callback.target,
          transactionId: callback.transactionId,
          via: "webhook",
        })
      : null;

    // One line per callback, so a late order can be traced to RM (large
    // paid_to_callback_s) or to us. Order ids and timing only: never the
    // payee, order detail or raw body.
    console.log(
      `[rm webhook] order=${callback.target?.orderId ?? callback.target?.orderNumber ?? "unknown"}` +
        ` matched_by=${callback.matchedBy} rm_status=${callback.status} method=${callback.method}` +
        ` paid_to_callback_s=${secondsSincePaid(callback.transactionAt, receivedAt)}` +
        ` signature_ok=${isValid} result=${result?.status ?? "none"} source=${result?.source ?? "none"}`,
    );

    return NextResponse.json({ code: "SUCCESS" });
  } catch (err) {
    console.error("Webhook error:", err);
    return NextResponse.json({ code: "ERROR" });
  }
}
