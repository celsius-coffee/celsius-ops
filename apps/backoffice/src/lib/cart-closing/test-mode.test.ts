import { describe, expect, it } from "vitest";
import {
  customerFacingCollected,
  isCartTestThread,
  parseCartTestCommand,
  preserveCartTestFlags,
} from "./test-mode";

describe("cart closing test-mode helpers", () => {
  it("parses start and exit commands case-insensitively", () => {
    expect(parseCartTestCommand("/test")).toBe("start");
    expect(parseCartTestCommand(" /TEST-CLOSING ")).toBe("start");
    expect(parseCartTestCommand("/ops")).toBe("exit");
    expect(parseCartTestCommand("/exit")).toBe("exit");
    expect(parseCartTestCommand("Hi")).toBeNull();
    expect(parseCartTestCommand("test")).toBeNull();
  });

  it("treats an open thread with collected.testMode as active", () => {
    expect(isCartTestThread({ status: "open", collected: { testMode: true } })).toBe(true);
    expect(isCartTestThread({ status: "quoted", collected: { testMode: true } })).toBe(true);
    expect(isCartTestThread({ status: "closed", collected: { testMode: true } })).toBe(false);
    expect(isCartTestThread({ status: "open", collected: {} })).toBe(false);
  });

  it("keeps test flags when the closing agent saves event details", () => {
    const saved = preserveCartTestFlags(
      { testMode: true, testStartedAt: "2026-12-20T00:00:00.000Z", cups: 100 },
      { cups: 200, location: "KL" },
    );
    expect(saved).toEqual({
      cups: 200,
      location: "KL",
      testMode: true,
      testStartedAt: "2026-12-20T00:00:00.000Z",
    });
    expect(customerFacingCollected(saved)).toEqual({ cups: 200, location: "KL" });
  });
});
