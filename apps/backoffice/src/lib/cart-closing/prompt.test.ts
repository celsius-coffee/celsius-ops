import { describe, expect, it } from "vitest";
import { containsCartEmoji } from "@celsius/shared";
import { CART_CLOSING_SYSTEM } from "./prompt";
import { TEST_MODE_OFF_REPLY, TEST_MODE_ON_REPLY } from "./test-mode";

describe("cart closing sales prompt", () => {
  it("encodes the 4-stage consultative playbook without emojis", () => {
    expect(containsCartEmoji(CART_CLOSING_SYSTEM)).toBe(false);
    expect(CART_CLOSING_SYSTEM).toContain("Never use emojis");
    expect(CART_CLOSING_SYSTEM).toContain("2 to 4 short lines");
    expect(CART_CLOSING_SYSTEM).toContain("Match the customer's language");
    expect(CART_CLOSING_SYSTEM).toContain("1. Qualify");
    expect(CART_CLOSING_SYSTEM).toContain("2. Recommend and frame value");
    expect(CART_CLOSING_SYSTEM).toContain("3. Guide to details, one step at a time");
    expect(CART_CLOSING_SYSTEM).toContain("4. Assumptive close");
    expect(CART_CLOSING_SYSTEM).toContain("Would 200 cups of 7 oz fit your crowd?");
    expect(CART_CLOSING_SYSTEM).toContain("RM 7.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 6.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 5.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 11.80");
    expect(CART_CLOSING_SYSTEM).toContain("Do not imitate any specific person");
    expect(CART_CLOSING_SYSTEM).toContain("send_booking_flow");
    expect(CART_CLOSING_SYSTEM).toContain("request_venue_location");
    expect(CART_CLOSING_SYSTEM).toContain("Send location");
    expect(CART_CLOSING_SYSTEM).not.toMatch(/Ammar/i);
  });

  it("keeps owner test-mode replies emoji-free", () => {
    expect(containsCartEmoji(TEST_MODE_ON_REPLY)).toBe(false);
    expect(containsCartEmoji(TEST_MODE_OFF_REPLY)).toBe(false);
  });
});
