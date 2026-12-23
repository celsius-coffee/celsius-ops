import { describe, it, expect, beforeAll } from "vitest";

// customer-jwt reads the secret at module load, so set it before import.
process.env.CUSTOMER_JWT_SECRET = "test-secret-for-order-history-jwt";

type JwtMod = typeof import("./customer-jwt");
let jwt: JwtMod;

beforeAll(async () => {
  jwt = await import("./customer-jwt");
});

describe("order-history session inspection", () => {
  it("rejects an expired token on the normal path and accepts it for order history", async () => {
    const token = jwt.signCustomerSession({
      memberId: "member-1784727096681-3etb",
      phone: "+601123093828",
      ttlSec: -60,
    });
    expect(token).toBeTruthy();
    expect(jwt.verifyCustomerSession(token)).toBeNull();

    const inspected = jwt.inspectCustomerSession(token, { allowExpired: true });
    expect(inspected?.expired).toBe(true);
    expect(inspected?.session.phone).toBe("+601123093828");
    expect(inspected?.session.sub).toBe("member-1784727096681-3etb");
    expect(jwt.shouldRefreshSession(inspected!.session)).toBe(true);
  });

  it("still rejects a token whose signature does not match", () => {
    const token = jwt.signCustomerSession({
      memberId: "member-1784727096681-3etb",
      phone: "+601123093828",
      ttlSec: -60,
    });
    const tampered = `${token!.slice(0, -2)}aa`;
    expect(jwt.inspectCustomerSession(tampered, { allowExpired: true })).toBeNull();
  });

  it("rejects an expired token issued more than two years ago", () => {
    const token = jwt.signCustomerSession({
      memberId: "member-1784727096681-3etb",
      phone: "+601123093828",
      ttlSec: 60,
    });
    const now = Math.floor(Date.now() / 1000);
    const inspected = jwt.inspectCustomerSession(token, {
      allowExpired: true,
      nowSec: now + jwt.ORDER_HISTORY_MAX_AGE_SEC + 10,
    });
    expect(inspected).toBeNull();
  });
});
