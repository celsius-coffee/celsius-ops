import { describe, it, expect } from "vitest";
import { resolveHistoryAccess, historyOrFilter } from "./order-history-access";
import type { CustomerSession } from "./customer-jwt";

// 21 Dec 2026, Putrajaya Conezion. Orders C-4937 and C-9318 were stored
// as customer_phone/loyalty_phone "+601123093828" with loyalty_id
// member-1784727096681-3etb. At 10:31 PM MYT the Orders tab still said
// "No orders yet". The previous fix (phone variants on this route) would
// have returned those rows — the phone on the row already matched. What
// failed was the session: production STRICT_CUSTOMER_AUTH answers 401
// once the 30-day JWT expires, and the app renders any failed fetch as
// an empty list. Reinstalling clears the persisted token.

const INCIDENT_PHONE = "+601123093828";
const INCIDENT_MEMBER = "member-1784727096681-3etb";

function session(partial: Partial<CustomerSession> = {}): CustomerSession {
  const now = 1_798_000_000;
  return {
    sub: INCIDENT_MEMBER,
    phone: INCIDENT_PHONE,
    iat: now - 40 * 24 * 60 * 60,
    exp: now - 10 * 24 * 60 * 60, // expired 10 days ago
    ...partial,
  };
}

describe("resolveHistoryAccess", () => {
  it("returns the session customer's phone variants and loyalty id even when the token is expired", () => {
    const access = resolveHistoryAccess({
      session: session({ phone: "01123093828" }),
      queryPhone: INCIDENT_PHONE,
      strict: true,
      nowSec: 1_798_000_000,
    });
    expect(access.ok).toBe(true);
    if (!access.ok) return;
    expect(access.phones).toContain("+601123093828");
    expect(access.phones).toContain("601123093828");
    expect(access.phones).toContain("01123093828");
    expect(access.loyaltyId).toBe(INCIDENT_MEMBER);
    expect(access.refresh).toBe(true);
  });

  it("uses the session phone when the query phone is a different number", () => {
    const access = resolveHistoryAccess({
      session: session(),
      queryPhone: "+60199999999",
      strict: true,
    });
    expect(access.ok).toBe(true);
    if (!access.ok) return;
    expect(access.phones).toContain(INCIDENT_PHONE);
    expect(access.phones).not.toContain("+60199999999");
  });

  it("rejects a strict read with no session instead of returning an empty list", () => {
    const access = resolveHistoryAccess({
      session: null,
      queryPhone: INCIDENT_PHONE,
      strict: true,
    });
    expect(access).toEqual({ ok: false, status: 401, error: "Unauthorized" });
  });

  it("keeps the legacy phone lookup when strict auth is off and there is no session", () => {
    const access = resolveHistoryAccess({
      session: null,
      queryPhone: "01123093828",
      strict: false,
    });
    expect(access.ok).toBe(true);
    if (!access.ok) return;
    expect(access.phones).toContain(INCIDENT_PHONE);
    expect(access.loyaltyId).toBeNull();
    expect(access.refresh).toBe(false);
  });
});

describe("historyOrFilter", () => {
  it("matches the incident customer's stored phone forms and loyalty id", () => {
    const access = resolveHistoryAccess({
      session: session(),
      queryPhone: INCIDENT_PHONE,
      strict: true,
    });
    expect(access.ok).toBe(true);
    if (!access.ok) return;
    const filter = historyOrFilter(access.phones, access.loyaltyId);
    expect(filter).toContain('customer_phone.in.(');
    expect(filter).toContain('"+601123093828"');
    expect(filter).toContain('"01123093828"');
    expect(filter).toContain('"601123093828"');
    expect(filter).toContain(`loyalty_id.eq."${INCIDENT_MEMBER}"`);
    expect(filter).not.toContain("+60199999999");
  });
});
