import { describe, it, expect } from "vitest";
import { canonicalPhone, phoneFromSessionToken } from "../apps/pickup-native/lib/session";

function tokenWithPhone(phone: string): string {
  const payload = Buffer.from(JSON.stringify({ phone, sub: "member-1", exp: 1 }), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `hdr.${payload}.sig`;
}

describe("phoneFromSessionToken", () => {
  it("reads the incident customer's phone out of a persisted token, including an expired one", () => {
    expect(phoneFromSessionToken(tokenWithPhone("+601123093828"))).toBe("+601123093828");
    expect(phoneFromSessionToken(tokenWithPhone("01123093828"))).toBe("+601123093828");
  });

  it("refuses a token whose phone is not a real number so a corrupt payload cannot wipe a good phone", () => {
    expect(phoneFromSessionToken(tokenWithPhone("x"))).toBeNull();
    expect(phoneFromSessionToken("not-a-jwt")).toBeNull();
    expect(phoneFromSessionToken(null)).toBeNull();
  });

  it("canonicalises the same way the order app stores customer_phone", () => {
    expect(canonicalPhone("011-2309 3828")).toBe("+601123093828");
  });
});
