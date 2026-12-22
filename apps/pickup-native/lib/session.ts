// Client-side session helpers. The JWT is verified on the server; the
// app only reads the payload so a persisted phone that drifted from the
// signed-in number can be repaired on launch. No secret lives here.

/** Canonical E.164 form: "+60123456789". Mirrors apps/order/src/lib/phone.ts. */
export function canonicalPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("60")) return `+${d}`;
  if (d.startsWith("0")) return `+6${d}`;
  return `+60${d}`;
}

function decodeBase64(b64: string): string {
  if (typeof atob === "function") return atob(b64);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const ch of b64) {
    if (ch === "=") break;
    const idx = alphabet.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((value >> bits) & 0xff);
    }
  }
  return out;
}

function decodePayload(token: string): { phone?: unknown } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = "=".repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(decodeBase64(b64 + pad)) as { phone?: unknown };
  } catch {
    return null;
  }
}

/** Phone inside a customer session JWT, canonicalised. Null when the
 *  token is missing, unreadable, or the phone is not a real number.
 *  Expiry is ignored: an expired token still names the customer, and
 *  the order-history endpoint accepts it so existing installs recover
 *  without a reinstall. */
export function phoneFromSessionToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const payload = decodePayload(token);
  if (!payload || typeof payload.phone !== "string") return null;
  const digits = payload.phone.replace(/\D/g, "");
  if (digits.length < 9 || digits.length > 15) return null;
  return canonicalPhone(payload.phone);
}
