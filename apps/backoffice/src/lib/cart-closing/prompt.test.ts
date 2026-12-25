import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cartPackageBaristas, cartPackageDuration, containsCartEmoji } from "@celsius/shared";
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
  it("makes one agent own every step and keep the approved messages unchanged", () => {
    expect(containsCartEmoji(CART_CLOSING_SYSTEM)).toBe(false);
    expect(CART_CLOSING_SYSTEM).not.toContain("—");
    expect(CART_CLOSING_SYSTEM).toContain("You run the whole conversation");
    expect(CART_CLOSING_SYSTEM).toContain("Every typed customer message comes to you");
    expect(CART_CLOSING_SYSTEM).toContain("Match the customer's language");
    expect(CART_CLOSING_SYSTEM).toContain("Please review the quotation.");
    expect(CART_CLOSING_SYSTEM).toContain("Do not rewrite them");
    expect(CART_CLOSING_SYSTEM).toContain("Never ask for the venue again");
    expect(CART_CLOSING_SYSTEM).toContain("Never treat a typed question as the venue");
    expect(CART_CLOSING_SYSTEM).toContain("never offer a discount");
    expect(CART_CLOSING_SYSTEM).toContain("Prices, discounts, and terms come from the system");
    expect(CART_CLOSING_SYSTEM).toContain("Proceed");
    expect(CART_CLOSING_SYSTEM).toContain("Pay deposit");
    expect(CART_CLOSING_SYSTEM).toContain("RM 7.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 10.90");
    expect(CART_CLOSING_SYSTEM).toContain("RM 8.90");
    expect(CART_CLOSING_SYSTEM).toContain("minimum package is 100 cups");
    expect(CART_CLOSING_SYSTEM).toContain("barista@celsiuscoffee.com");
    expect(CART_CLOSING_SYSTEM).toContain("13 Jan 2027");
    expect(CART_CLOSING_SYSTEM).toContain('No "Haha", jokes, or long apologies');
    expect(CART_CLOSING_SYSTEM.toLowerCase()).not.toMatch(/halal/);
    expect(CART_CLOSING_SYSTEM).not.toMatch(/Ammar/i);
  });

  it("states the same hours and baristas as the price table for every cup count", () => {
    expect(CART_CLOSING_SYSTEM).toContain("101 to 199 cups get 3 hours and 2 baristas");
    expect(CART_CLOSING_SYSTEM).toContain("201 cups and above, including 400 and 500, get 4 hours and 3 baristas");
    for (const [cups, hours, baristas] of [[101, 3, 2], [199, 3, 2], [201, 4, 3], [400, 4, 3], [500, 4, 3]]) {
      expect(cartPackageDuration(cups)).toBe(`${hours} hours`);
      expect(cartPackageBaristas(cups)).toBe(baristas);
    }
    expect(CART_CLOSING_SYSTEM).toContain("Do not suggest fewer cups");
  });

  it("answers Malay in natural Malay without translating button names or amounts", () => {
    expect(CART_CLOSING_SYSTEM).toContain("Reply in the language of their latest message");
    expect(CART_CLOSING_SYSTEM).toContain("Never write textbook or translated Malay");
    expect(CART_CLOSING_SYSTEM).toContain("Write button names exactly as they appear, in English");
    expect(CART_CLOSING_SYSTEM).toContain("Keep every amount, date and condition exactly the same");
    // Tone examples must obey the same rules: no price before the quotation.
    const examples = CART_CLOSING_SYSTEM.split("Examples of the tone.")[1].split("Language and format:")[0];
    expect(examples).toContain("Tekan Get quotation");
    expect(examples).not.toMatch(/RM/);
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
