import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { PIN_LIMITS, clientAddress, pinAttemptsExceeded } from "./pos-pin-limit";

const from = (ip: string) =>
  new NextRequest("https://office.test/api/pos/auth/verify-manager", {
    method: "POST",
    headers: { "x-forwarded-for": `${ip}, 10.0.0.1` },
  });

describe("PIN tries on the POS", () => {
  it("reads the caller's address from the first forwarded hop", () => {
    expect(clientAddress(from("203.0.113.9"))).toBe("203.0.113.9");
  });

  it("lets a normal number of tries through, then answers 429", async () => {
    const ip = "198.51.100.77";
    for (let i = 0; i < PIN_LIMITS.manager; i++) {
      expect(await pinAttemptsExceeded(from(ip), "manager")).toBeNull();
    }
    const blocked = await pinAttemptsExceeded(from(ip), "manager");
    expect(blocked?.status).toBe(429);
    expect(blocked?.headers.get("Retry-After")).toBeTruthy();
  });

  it("counts each address on its own", async () => {
    expect(await pinAttemptsExceeded(from("198.51.100.78"), "manager")).toBeNull();
  });
});
