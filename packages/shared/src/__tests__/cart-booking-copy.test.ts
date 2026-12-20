import { describe, expect, it } from "vitest";
import {
  CART_CLOSING_FALLBACK_REPLY,
  cartBalanceReminderMessage,
  cartDepositPaidMessage,
  cartInvoiceCaption,
  cartPaidInFullMessage,
  cartPaidInvoiceCaption,
  containsCartEmoji,
  stripCartWhatsAppCopy,
} from "../cart-booking-copy";

describe("cart WhatsApp copy", () => {
  it("strips emojis and em-dashes from customer copy", () => {
    expect(stripCartWhatsAppCopy("Hi 👋 thanks — see you ☕")).toBe("Hi thanks, see you");
    expect(containsCartEmoji("Book now 🎉")).toBe(true);
    expect(containsCartEmoji("Book now")).toBe(false);
  });

  it("keeps automated templates short and emoji-free", () => {
    const samples = [
      CART_CLOSING_FALLBACK_REPLY,
      cartDepositPaidMessage({ remainingRm: 990, eventDate: "2026-12-27" }),
      cartPaidInFullMessage({ eventDate: "2026-12-22", eventTime: "2pm-5pm" }),
      cartBalanceReminderMessage({
        customerName: "Aina",
        eventDate: "2026-12-27",
        remainingRm: 990,
        checkoutUrl: "https://checkout.stripe.com/test",
      }),
      cartInvoiceCaption({ invoiceNumber: "CART-1", paymentMode: "deposit", amountDueNowRm: 100 }),
      cartInvoiceCaption({ invoiceNumber: "CART-1", paymentMode: "full_payment", amountDueNowRm: 1090 }),
      cartPaidInvoiceCaption(true),
      cartPaidInvoiceCaption(false),
    ];
    for (const sample of samples) {
      expect(containsCartEmoji(sample)).toBe(false);
      expect(sample.split("\n").length).toBeLessThanOrEqual(4);
    }
    expect(CART_CLOSING_FALLBACK_REPLY).toContain("event date");
    expect(CART_CLOSING_FALLBACK_REPLY).toContain("guests");
    expect(CART_CLOSING_FALLBACK_REPLY).not.toMatch(/venue address|cup size|menu notes/i);
  });
});
