import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  updated: [] as Array<{ patch: unknown; phones: string[] }>,
  matched: [{ id: "m1" }] as Array<{ id: string }>,
  sendText: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/loyalty/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      update: (patch: unknown) => ({
        in: (_col: string, phones: string[]) => ({
          select: async () => { h.updated.push({ patch, phones }); return { data: h.matched, error: null }; },
        }),
      }),
    }),
  },
}));
vi.mock("@/lib/whatsapp", () => ({ sendWhatsAppText: h.sendText }));
vi.mock("@/lib/loyalty/push", () => ({ pushTokensByMember: vi.fn(), sendPushToTokens: vi.fn() }));

import { LOOPS, OFFER_CANDIDATES, composeMessage, countsAsEvidence, validPhrase, type LoopKey } from "./loop-engine";
import { handlePromoOptOut, isPromoOptOut } from "./promo-opt-out";

const ACTIVE: LoopKey[] = ["winback", "welcome", "lapsed_deep", "aov_push", "birthday"];

describe("offer texts", () => {
  it("names the voucher's last full day in Malaysia", () => {
    // Lapses 6 Jan 09:00 MYT, so 5 Jan is the last day it works all day.
    expect(validPhrase("2027-01-06T01:00:00Z")).toBe("Valid till 5 Jan. ");
    // 31 Dec 17:00 UTC is already 1 Jan in Malaysia.
    expect(validPhrase("2026-12-31T17:00:00Z")).toBe("Valid till 31 Dec. ");
    expect(validPhrase(null)).toBe("");
  });

  it("every running offer text carries the date and fits one SMS", () => {
    for (const key of ACTIVE) {
      for (const c of OFFER_CANDIDATES.filter((o) => LOOPS[key].candidateKeys.includes(o.key))) {
        const raw = composeMessage(key, c);
        expect(raw, `${key}/${c.key}`).toContain("{valid}");
        const text = raw.replace(/\{valid\}/g, "Valid till 30 Sep. ").replace(/\{name\}/g, "Muhammad");
        // The gateway prepends up to 22 characters; one SMS holds 160.
        expect(text.length + 22, `${key}/${c.key}: ${text}`).toBeLessThanOrEqual(160);
      }
    }
  });
});

describe("win-back audience", () => {
  it("texts only members with 2+ visits and never offers an RM40+ bar", () => {
    for (const key of ["winback", "lapsed_deep"] as const) {
      expect(LOOPS[key].trigger?.segmentOpts.minVisits).toBe(2);
      expect(LOOPS[key].candidateKeys.filter((k) => /min(40|50)$/.test(k))).toEqual([]);
    }
  });

  it("learns only from rounds sent to the current audience", () => {
    expect(countsAsEvidence("winback", "Lapsed 30–60d (400 reachable, 10% holdout)")).toBe(false);
    expect(countsAsEvidence("winback", "Lapsed 30–60d · 2+ visits (90 reachable, 25% holdout)")).toBe(true);
    expect(countsAsEvidence("welcome", "New members")).toBe(true);
  });
});

describe("STOP on WhatsApp", () => {
  beforeEach(() => { h.updated.length = 0; h.matched = [{ id: "m1" }]; h.sendText.mockClear(); });

  it("matches a whole stop word only", () => {
    for (const t of ["STOP", " stop. ", "Berhenti", "unsubscribe"]) expect(isPromoOptOut(t)).toBe(true);
    for (const t of ["stop by at 3pm?", "don't stop", "", null]) expect(isPromoOptOut(t)).toBe(false);
  });

  it("opts the member out under every stored phone form and confirms", async () => {
    expect(await handlePromoOptOut("60123456789", "STOP")).toBe(true);
    expect(h.updated).toEqual([{ patch: { sms_opt_out: true }, phones: ["+60123456789", "60123456789", "0123456789"] }]);
    expect(h.sendText).toHaveBeenCalledOnce();
  });

  it("leaves any other message alone", async () => {
    expect(await handlePromoOptOut("60123456789", "Is the cart free on Friday?")).toBe(false);
    expect(h.updated).toEqual([]);
    expect(h.sendText).not.toHaveBeenCalled();
  });
});
