// ==========================================
// Login codes: SMS while WhatsApp is failing, WhatsApp again once it works
// ==========================================
//
// Meta accepts a message first and reports a failure seconds later, by webhook
// only. On 31 Dec 2026 an unpaid Meta bill made every login code fail that way
// for hours. So each code carries a tag (`biz_opaque_callback_data`) that Meta
// returns with the delivery status, and:
//   - a failed code goes out again by SMS straight away, once;
//   - a failure that is not about that one customer pauses WhatsApp for codes,
//     so everyone gets SMS;
//   - while paused, one customer's code every PROBE_EVERY_MS tries WhatsApp.
//     Delivered: WhatsApp is back on. Failed: that customer gets the SMS.
// The owner's own setting (`app_settings.otp_channel`) is never changed.

import type { SupabaseClient } from '@supabase/supabase-js';
import { providerAutoPrependsSender, resolveSmsProvider, sendSMS } from './sms';

export const OTP_HEALTH_KEY = 'otp_whatsapp_health';
export const OTP_TTL_MS = 5 * 60 * 1000;
export const PROBE_EVERY_MS = 15 * 60 * 1000;

/** Meta error codes about one recipient only: not on WhatsApp, opted out, sent too often. */
const ONE_CUSTOMER_ERRORS = new Set([130472, 131021, 131026, 131030, 131047, 131049, 131050, 131056]);

export interface OtpWhatsAppHealth {
  paused: boolean;
  /** When codes moved to SMS. */
  since?: string;
  /** What Meta said. */
  reason?: string;
  /** Send time (ms) of the newest code that failed for everyone. */
  failedSentAt?: number;
  /** Last time (ms) a code tried WhatsApp while paused. */
  lastTryAt?: number;
  /** Send time (ms) of the code whose delivery ended the last pause. */
  restoredSentAt?: number;
}

export interface OtpDeliveryStatus {
  status: string;
  biz_opaque_callback_data?: string;
  errors?: Array<{ code?: number; title?: string; message?: string }>;
}

export function otpDeliveryTag(id: string, expiresAt: Date): string {
  return `otp|${id}|${expiresAt.getTime()}`;
}

export function parseOtpDeliveryTag(tag: string | undefined): { id: string; expiresMs: number } | null {
  const m = /^otp\|([\w-]+)\|(\d+)$/.exec(tag ?? '');
  return m ? { id: m[1], expiresMs: Number(m[2]) } : null;
}

export function otpSmsText(code: string, purpose: string, provider: Parameters<typeof providerAutoPrependsSender>[0]): string {
  // SMS123 needs the "RM0 [CelsiusCoffee]" prefix to match approved templates;
  // SMS Niaga prepends its own at the gateway, so ours is left out there.
  const prefix = providerAutoPrependsSender(provider) ? '' : 'RM0 [CelsiusCoffee] ';
  return purpose === 'redeem'
    ? `${prefix}Your Celsius Coffee redemption code is: ${code}. Valid for 5 minutes.`
    : `${prefix}Your Celsius Coffee verification code is: ${code}. Valid for 5 minutes.`;
}

async function readHealth(db: SupabaseClient): Promise<{ health: OtpWhatsAppHealth; updatedAt: string | null }> {
  const { data, error } = await db
    .from('app_settings')
    .select('value, updated_at')
    .eq('key', OTP_HEALTH_KEY)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const value = data?.value as OtpWhatsAppHealth | undefined;
  return {
    health: value && typeof value === 'object' ? value : { paused: false },
    updatedAt: (data?.updated_at as string | undefined) ?? null,
  };
}

async function saveHealth(db: SupabaseClient, value: OtpWhatsAppHealth): Promise<void> {
  const { error } = await db
    .from('app_settings')
    .upsert({ key: OTP_HEALTH_KEY, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) throw new Error(error.message);
}

/** May this code go by WhatsApp? While paused, only one code per PROBE_EVERY_MS may. */
export async function canTryWhatsAppOtp(db: SupabaseClient, now = Date.now()): Promise<boolean> {
  try {
    const { health, updatedAt } = await readHealth(db);
    if (!health.paused) return true;
    if (now - (health.lastTryAt ?? 0) < PROBE_EVERY_MS) return false;
    // Two customers at once: only the one whose update still matches gets the try.
    const { data, error } = await db
      .from('app_settings')
      .update({ value: { ...health, lastTryAt: now }, updated_at: new Date(now).toISOString() })
      .eq('key', OTP_HEALTH_KEY)
      .eq('updated_at', updatedAt)
      .select('key');
    return !error && !!data && data.length > 0;
  } catch (e) {
    console.warn('[otp] WhatsApp health read failed:', e instanceof Error ? e.message : String(e));
    return true;
  }
}

/** Send the same code by SMS. The expiry in the tag must still match, so a repeated webhook sends nothing. */
async function resendBySms(db: SupabaseClient, tag: { id: string; expiresMs: number }): Promise<void> {
  if (tag.expiresMs <= Date.now()) return;
  const { data, error } = await db
    .from('otp_codes')
    .update({ expires_at: new Date(Date.now() + OTP_TTL_MS).toISOString() })
    .eq('id', tag.id)
    .eq('verified', false)
    .eq('expires_at', new Date(tag.expiresMs).toISOString())
    .select('phone, code, purpose');
  if (error) throw new Error(error.message);
  const row = data?.[0] as { phone: string; code: string; purpose: string | null } | undefined;
  if (!row) return; // Used, already sent again, or replaced by a newer code.
  const provider = await resolveSmsProvider(db);
  const sent = await sendSMS(row.phone, otpSmsText(row.code, row.purpose ?? 'login', provider), { provider });
  if (sent.success) console.log('[otp] WhatsApp failed, code sent by SMS');
  else console.error('[otp] WhatsApp failed and so did the SMS:', sent.error);
}

/** Webhook side. Ignores every message that is not a login code. Never throws. */
export async function handleOtpDeliveryStatus(getDb: () => SupabaseClient, status: OtpDeliveryStatus): Promise<void> {
  const tag = parseOtpDeliveryTag(status.biz_opaque_callback_data);
  if (!tag) return;
  const sentAt = tag.expiresMs - OTP_TTL_MS;
  try {
    const db = getDb();
    if (status.status === 'failed') {
      const error = status.errors?.[0];
      const reason = error?.message || error?.title || 'no reason given';
      console.warn(`[otp] WhatsApp code failed code=${error?.code ?? '?'} reason=${reason}`);
      // The waiting customer comes first; a problem here must not stop the pause below.
      await resendBySms(db, tag).catch((e) => console.error('[otp] SMS resend failed:', e instanceof Error ? e.message : e));
      if (error?.code && ONE_CUSTOMER_ERRORS.has(error.code)) return;
      const { health } = await readHealth(db);
      if (sentAt <= (health.restoredSentAt ?? 0)) return; // Late news from before WhatsApp recovered.
      await saveHealth(db, {
        ...health,
        paused: true,
        since: health.paused ? health.since : new Date().toISOString(),
        reason,
        failedSentAt: Math.max(sentAt, health.failedSentAt ?? 0),
        lastTryAt: health.paused ? (health.lastTryAt ?? Date.now()) : Date.now(),
      });
    } else if (status.status === 'delivered' || status.status === 'read') {
      const { health } = await readHealth(db);
      if (!health.paused || sentAt <= (health.failedSentAt ?? 0)) return;
      await saveHealth(db, { paused: false, restoredSentAt: sentAt });
      console.log('[otp] WhatsApp delivers again, login codes are back on WhatsApp');
    }
  } catch (e) {
    console.error('[otp] delivery status not handled:', e instanceof Error ? e.message : e);
  }
}
