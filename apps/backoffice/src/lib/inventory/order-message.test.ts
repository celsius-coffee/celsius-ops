import { describe, expect, it } from "vitest";
import { buildOrderMessage, orderWhatsAppLinks, whatsAppNumber } from "./order-message";

const order = {
  orderNumber: "CC-SA-0101",
  outletName: "Shah Alam",
  deliveryDate: "2026-12-29T00:00:00.000Z",
  items: [
    { name: "Fresh milk", quantity: 3, unit: "Carton (12 x 1L)" },
    { name: "Whipping cream", quantity: 2, unit: "1L" },
  ],
};
const now = new Date("2026-12-26T19:00:00Z"); // 3:00 AM on the 27th in Malaysia

describe("buildOrderMessage", () => {
  it("puts one item on each row with the order number and delivery day", () => {
    const lines = buildOrderMessage(order, now).split("\n");
    expect(lines).toContain("*Purchase order CC-SA-0101*");
    expect(lines).toContain("Order date: 27 Dec 2026");
    expect(lines).toContain("1. Fresh milk: 3 × Carton (12 x 1L)");
    expect(lines).toContain("2. Whipping cream: 2 × 1L");
    expect(lines.find((l) => l.startsWith("Delivery date:"))).toContain("29 Dec");
  });
  it("adds the note before the thank you, exactly as typed", () => {
    const msg = buildOrderMessage({ ...order, notes: "Call $& first" }, now);
    expect(msg).toContain("\nNotes: Call $& first\n\nCan you confirm");
  });
});

describe("orderWhatsAppLinks", () => {
  it("adds the country code to a local number", () => {
    expect(whatsAppNumber("012-345 6789")).toBe("60123456789");
    expect(whatsAppNumber("+60 12-345 6789")).toBe("60123456789");
  });
  it("still offers the picker when no number is saved", () => {
    const links = orderWhatsAppLinks("", "Hi & bye");
    expect(links.direct).toBeNull();
    expect(links.picker).toBe("https://wa.me/?text=Hi%20%26%20bye");
  });
});
