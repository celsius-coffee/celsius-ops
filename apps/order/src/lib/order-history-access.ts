// Who an order-history read is allowed to see.
//
// The Orders tab used to trust the `phone` query param and, under
// STRICT_CUSTOMER_AUTH, reject a missing or expired Bearer with 401.
// The app keeps the customer "signed in" from a persisted phone even
// after the 30-day JWT dies, then renders that 401 as "No orders yet".
// A reinstall clears AsyncStorage and the next OTP mints a fresh token.
//
// Identity for this read is the session when one is present — including
// a signature-valid token whose exp has passed. The query phone is only
// the lookup key for the legacy unauthenticated path (strict auth off).
// A mismatched query phone must not 403: the persisted phone and the
// token can drift, and a 403 was another path onto the empty screen.

import { canonicalPhone, phoneVariants } from "./phone";
import type { CustomerSession } from "./customer-jwt";
import { shouldRefreshSession } from "./customer-jwt";

export type HistoryAccess =
  | { ok: false; status: 400 | 401; error: string }
  | {
      ok: true;
      phones: string[];
      loyaltyId: string | null;
      refresh: boolean;
    };

export function resolveHistoryAccess(args: {
  session: CustomerSession | null;
  queryPhone: string | null;
  strict: boolean;
  nowSec?: number;
}): HistoryAccess {
  const nowSec = args.nowSec ?? Math.floor(Date.now() / 1000);

  if (args.session) {
    const phone = canonicalPhone(args.session.phone);
    const loyaltyId = args.session.sub.trim() ? args.session.sub.trim() : null;
    return {
      ok: true,
      phones: phoneVariants(phone),
      loyaltyId,
      refresh: shouldRefreshSession(args.session, nowSec),
    };
  }

  if (args.strict) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  if (!args.queryPhone) {
    return { ok: false, status: 400, error: "Missing phone" };
  }

  return {
    ok: true,
    phones: phoneVariants(canonicalPhone(args.queryPhone)),
    loyaltyId: null,
    refresh: false,
  };
}

/** PostgREST `or` filter. Values are double-quoted so a leading `+`
 *  and the hyphens in a loyalty id cannot break the parser. */
export function historyOrFilter(phones: string[], loyaltyId: string | null): string {
  const quoted = phones.map((p) => `"${p.replace(/"/g, "")}"`).join(",");
  const parts = [
    `customer_phone.in.(${quoted})`,
    `loyalty_phone.in.(${quoted})`,
  ];
  if (loyaltyId) {
    parts.push(`loyalty_id.eq."${loyaltyId.replace(/"/g, "")}"`);
  }
  return parts.join(",");
}
