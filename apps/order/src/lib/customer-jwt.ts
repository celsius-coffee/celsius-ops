import { createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

// Hand-rolled HS256 token. Avoids adding `jose` as a dep to the order
// app (backoffice already has it; we don't here yet) and keeps the
// signing surface tiny — there's nothing fancy going on, just a
// signed assertion that "this phone OTP-verified at this time".
//
// Payload shape:
//   { sub: <member_id>, phone: <e164>, iat: <unix>, exp: <unix> }

// Read lazily so a test can set CUSTOMER_JWT_SECRET after this module
// has already been imported by another file in the same vitest process.
function secret(): string {
  return process.env.CUSTOMER_JWT_SECRET ?? process.env.JWT_SECRET ?? "";
}
const DEFAULT_TTL_SEC = 60 * 60 * 24 * 30; // 30 days

export type CustomerSession = {
  sub:   string; // member_id (when known) — empty string before first order
  phone: string; // E.164
  iat:   number;
  exp:   number;
};

function b64url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromB64url(s: string): Buffer {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

function hmac(payload: string): string {
  const key = secret();
  if (!key) throw new Error("CUSTOMER_JWT_SECRET / JWT_SECRET not set");
  return b64url(createHmac("sha256", key).update(payload).digest());
}

/** Sign a customer session token. Returns null only if the secret is
 *  missing — caller must treat null as "auth disabled, skip the
 *  Bearer-header path" rather than failing the request. */
export function signCustomerSession(args: {
  memberId: string | null;
  phone:    string;
  ttlSec?:  number;
}): string | null {
  if (!secret()) return null;
  const now = Math.floor(Date.now() / 1000);
  const payload: CustomerSession = {
    sub:   args.memberId ?? "",
    phone: args.phone,
    iat:   now,
    exp:   now + (args.ttlSec ?? DEFAULT_TTL_SEC),
  };
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig  = hmac(`${head}.${body}`);
  return `${head}.${body}.${sig}`;
}

/** How long after issue a signed token may still unlock order history.
 *  The app persists the JWT and never refreshes it. Once `exp` passes,
 *  STRICT_CUSTOMER_AUTH answers 401, and the Orders tab renders that
 *  failure as "No orders yet". Deleting the app clears the dead token
 *  and a fresh OTP mints a new one — which is why a reinstall "fixes"
 *  it, and why existing installs stay stuck. Two years from `iat`
 *  covers every token issued since customer JWTs shipped. The history
 *  endpoint also returns a fresh token so clients that store it slide
 *  the window. Other routes still reject expired tokens. */
export const ORDER_HISTORY_MAX_AGE_SEC = 60 * 60 * 24 * 730;

/** Re-issue when the presented token is inside this window of expiry,
 *  or already past it. Clients that persist the replacement stop
 *  depending on the long read grace. */
export const SESSION_REFRESH_WITHIN_SEC = 60 * 60 * 24 * 7;

export type InspectedSession = {
  session: CustomerSession;
  expired: boolean;
};

/** Verify signature and parse. Returns null on any failure (bad shape,
 *  bad signature, missing secret). Does NOT throw.
 *
 *  Default: expired tokens are rejected, matching every member-scoped
 *  route. `allowExpired` is only for the read-only order-history path,
 *  and still rejects a token older than ORDER_HISTORY_MAX_AGE_SEC. */
export function inspectCustomerSession(
  token: string | null | undefined,
  opts?: { allowExpired?: boolean; nowSec?: number },
): InspectedSession | null {
  if (!token || !secret()) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [head, body, sig] = parts;
  const expected = hmac(`${head}.${body}`);
  // Constant-time compare. Length check first because timingSafeEqual
  // throws on length mismatch — we want a silent reject.
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let parsed: CustomerSession;
  try {
    parsed = JSON.parse(fromB64url(body).toString("utf8")) as CustomerSession;
  } catch {
    return null;
  }
  if (typeof parsed.exp !== "number") return null;
  const now = opts?.nowSec ?? Math.floor(Date.now() / 1000);
  const expired = parsed.exp < now;
  if (!opts?.allowExpired) {
    if (expired) return null;
    return { session: parsed, expired: false };
  }
  if (typeof parsed.iat !== "number") return null;
  if (now > parsed.iat + ORDER_HISTORY_MAX_AGE_SEC) return null;
  return { session: parsed, expired };
}

/** Verify and parse. Returns null on any failure (bad shape, bad
 *  signature, expired, missing secret). Does NOT throw. */
export function verifyCustomerSession(token: string | null | undefined): CustomerSession | null {
  return inspectCustomerSession(token)?.session ?? null;
}

function bearerToken(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (!auth || !auth.toLowerCase().startsWith("bearer ")) return null;
  return auth.slice(7).trim();
}

/** Pull and verify the bearer token off a NextRequest. Null when
 *  absent / invalid — callers decide whether absence is fatal. */
export function readCustomerSession(req: NextRequest): CustomerSession | null {
  const token = bearerToken(req);
  if (!token) return null;
  return verifyCustomerSession(token);
}

/** Like readCustomerSession, but order history may accept a signature-
 *  valid token whose 30-day `exp` has passed. */
export function readOrderHistorySession(req: NextRequest): InspectedSession | null {
  const token = bearerToken(req);
  if (!token) return null;
  return inspectCustomerSession(token, { allowExpired: true });
}

/** True when the history endpoint should hand back a replacement JWT. */
export function shouldRefreshSession(session: CustomerSession, nowSec = Math.floor(Date.now() / 1000)): boolean {
  return session.exp - nowSec < SESSION_REFRESH_WITHIN_SEC;
}

/** Strict mode flag — set STRICT_CUSTOMER_AUTH=true in the order
 *  app's env once every active client (pickup-native + any web
 *  clients) consistently sends a Bearer token. While unset,
 *  endpoints fall through to the legacy body-trust path so the
 *  PWA at order.celsiuscoffee.com keeps working. */
export const STRICT_CUSTOMER_AUTH =
  (process.env.STRICT_CUSTOMER_AUTH ?? "").toLowerCase() === "true";

/** Convenience guard for member-scoped routes. When STRICT mode is
 *  on, returns a 401 NextResponse if no valid Bearer is present.
 *  When STRICT is off, returns null and the caller falls through to
 *  the legacy body-trust path. Either way, callers should still
 *  cross-check that the session phone matches the body phone. */
export function requireCustomerSession(req: NextRequest):
  | { session: CustomerSession; error: null }
  | { session: null; error: Response | null }
{
  const session = readCustomerSession(req);
  if (session) return { session, error: null };
  if (STRICT_CUSTOMER_AUTH) {
    return {
      session: null,
      error: Response.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  return { session: null, error: null };
}
