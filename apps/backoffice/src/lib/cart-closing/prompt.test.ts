import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { containsCartEmoji } from "@celsius/shared";
import { CART_CLOSING_SYSTEM } from "./prompt";
import { TEST_MODE_OFF_REPLY, TEST_MODE_ON_REPLY } from "./test-mode";

function cartSource(dir: string, prefix?: string): string {
  return readdirSync(dir)
    .filter((name) => (prefix ? name.startsWith(prefix) : true))
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => readFileSync(path.join(dir, name), "utf8"))
    .join("\n");
}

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
    expect(CART_CLOSING_SYSTEM).toContain("Always quote the standard listed price");
    expect(CART_CLOSING_SYSTEM).toContain("Never offer a discount");
    expect(CART_CLOSING_SYSTEM).toContain("Adjust");
    expect(CART_CLOSING_SYSTEM).not.toContain("apply_closing_discount");
    expect(CART_CLOSING_SYSTEM).not.toContain("up to RM 100 off");
    expect(CART_CLOSING_SYSTEM).toContain("Custom Coffee Cart and Cups Branding, +RM 300");
    expect(CART_CLOSING_SYSTEM).toContain("Step 3. Close.");
    expect(CART_CLOSING_SYSTEM).toContain("Pay button");
    expect(CART_CLOSING_SYSTEM).not.toContain("Proceed Booking");
    expect(CART_CLOSING_SYSTEM).toContain("RM 7.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 6.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 5.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 10.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 9.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 8.90");
    expect(CART_CLOSING_SYSTEM).not.toContain("RM 11.80");
    expect(CART_CLOSING_SYSTEM).not.toContain("RM 11.90");
    expect(CART_CLOSING_SYSTEM).toContain("Black, Latte");
    expect(CART_CLOSING_SYSTEM).toContain("Caramel Latte, Hazelnut Latte");
    expect(CART_CLOSING_SYSTEM).toContain("Matcha, Chocolate");
    expect(CART_CLOSING_SYSTEM).toContain("Oat milk available");
    expect(CART_CLOSING_SYSTEM).toContain("Do not offer any drink outside this list");
    expect(CART_CLOSING_SYSTEM).toContain("13A");
    expect(CART_CLOSING_SYSTEM).toContain("13 Jan 2027");
    expect(CART_CLOSING_SYSTEM).toContain("send_booking_flow");
    expect(CART_CLOSING_SYSTEM).toContain("Never ask for the venue again");
    expect(CART_CLOSING_SYSTEM).toContain("Do not send another photo");
    expect(CART_CLOSING_SYSTEM).toContain("Proceed");
    expect(CART_CLOSING_SYSTEM).toContain("Never save a typed question as the venue");
    expect(CART_CLOSING_SYSTEM).not.toMatch(/Ammar/i);
    expect(CART_CLOSING_SYSTEM).not.toContain("Would 200 cups of 7 oz fit your crowd?");
    expect(CART_CLOSING_SYSTEM).toContain("Skip Western filler");
    expect(CART_CLOSING_SYSTEM).toContain("minimum package is 100 cups");
    expect(CART_CLOSING_SYSTEM).toContain("exact cup count");
    expect(CART_CLOSING_SYSTEM).toContain("barista@celsiuscoffee.com");
    expect(CART_CLOSING_SYSTEM).toContain("Do not round 150 up to 200");
    expect(CART_CLOSING_SYSTEM).not.toMatch(/hello@gosame\.co/i);
  });

  it("only mentions barista@celsiuscoffee.com in cart closing and cart booking source", () => {
    const blob = [
      cartSource(path.resolve(__dirname)),
      cartSource(path.resolve(__dirname, "../../../../../packages/shared/src"), "cart-booking"),
    ].join("\n");
    expect(blob).not.toMatch(/hello@gosame\.co/i);
    expect(blob).not.toMatch(/gosame\.co/i);
    const emails = blob.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? [];
    expect(emails.length).toBeGreaterThan(0);
    for (const email of emails) {
      expect(email.toLowerCase()).toBe("barista@celsiuscoffee.com");
    }
  });

  it("keeps owner test-mode replies emoji-free", () => {
    expect(containsCartEmoji(TEST_MODE_ON_REPLY)).toBe(false);
    expect(containsCartEmoji(TEST_MODE_OFF_REPLY)).toBe(false);
  });
});
