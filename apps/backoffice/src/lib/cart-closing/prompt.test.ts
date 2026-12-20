import { describe, expect, it } from "vitest";
import { containsCartEmoji } from "@celsius/shared";
import { CART_CLOSING_SYSTEM } from "./prompt";
import { TEST_MODE_OFF_REPLY, TEST_MODE_ON_REPLY } from "./test-mode";

describe("cart closing sales prompt", () => {
  it("encodes the snappy 3-step Malaysian close without emojis or banned filler", () => {
    expect(containsCartEmoji(CART_CLOSING_SYSTEM)).toBe(false);
    expect(CART_CLOSING_SYSTEM).not.toContain("—");
    expect(CART_CLOSING_SYSTEM).toContain("Never use emojis");
    expect(CART_CLOSING_SYSTEM).toContain("Never mention dietary certification");
    expect(CART_CLOSING_SYSTEM).toContain("Match the customer's language");
    expect(CART_CLOSING_SYSTEM).toContain("Step 1. First reply.");
    expect(CART_CLOSING_SYSTEM).toContain("Step 2. Recommend, quote, and one-tap form.");
    expect(CART_CLOSING_SYSTEM).toContain("Do not force a package choice");
    expect(CART_CLOSING_SYSTEM).toContain("already sent on the first enquiry");
    expect(CART_CLOSING_SYSTEM).toContain("Do not dump the menu");
    expect(CART_CLOSING_SYSTEM).toContain("roughly how many cups or guests");
    expect(CART_CLOSING_SYSTEM.toLowerCase()).not.toMatch(/halal/);
    expect(CART_CLOSING_SYSTEM).toContain("Only list all three packages if the customer asks");
    expect(CART_CLOSING_SYSTEM).toContain("Always quote the standard listed price first");
    expect(CART_CLOSING_SYSTEM).toContain("Never proactively mention or offer a discount");
    expect(CART_CLOSING_SYSTEM).toContain("up to RM 100 off");
    expect(CART_CLOSING_SYSTEM).toContain("apply_closing_discount");
    expect(CART_CLOSING_SYSTEM).toContain("check with the boss or team");
    expect(CART_CLOSING_SYSTEM).toContain("Custom Coffee Cart and Cups Branding, +RM 300");
    expect(CART_CLOSING_SYSTEM).toContain("Step 3. Close.");
    expect(CART_CLOSING_SYSTEM).toContain("RM 7.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 6.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 5.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 11.80");
    expect(CART_CLOSING_SYSTEM).toContain("Black, Latte");
    expect(CART_CLOSING_SYSTEM).toContain("Caramel Latte, Hazelnut Latte");
    expect(CART_CLOSING_SYSTEM).toContain("Matcha, Chocolate");
    expect(CART_CLOSING_SYSTEM).toContain("Oat milk available");
    expect(CART_CLOSING_SYSTEM).toContain("Do not offer any drink outside this list");
    expect(CART_CLOSING_SYSTEM).toContain("13A");
    expect(CART_CLOSING_SYSTEM).toContain("13 Jan 2027");
    expect(CART_CLOSING_SYSTEM).toContain("send_booking_flow");
    expect(CART_CLOSING_SYSTEM).toContain("request_venue_location");
    expect(CART_CLOSING_SYSTEM).toContain("Never send a cart photo or poster");
    expect(CART_CLOSING_SYSTEM).not.toContain("send_cart_photo");
    expect(CART_CLOSING_SYSTEM).toContain("Send location");
    expect(CART_CLOSING_SYSTEM).not.toMatch(/Ammar/i);
    expect(CART_CLOSING_SYSTEM).not.toContain("Would 200 cups of 7 oz fit your crowd?");
    expect(CART_CLOSING_SYSTEM).toContain("Skip Western filler");
  });

  it("keeps owner test-mode replies emoji-free", () => {
    expect(containsCartEmoji(TEST_MODE_ON_REPLY)).toBe(false);
    expect(containsCartEmoji(TEST_MODE_OFF_REPLY)).toBe(false);
  });
});
