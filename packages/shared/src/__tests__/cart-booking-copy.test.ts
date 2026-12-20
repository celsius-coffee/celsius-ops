import { describe, expect, it } from "vitest";
import {
  CART_CLOSING_FALLBACK_REPLY,
  CART_EVENT_DRINK_MENU,
  CART_EVENTS_HERO_IMAGE_URL,
  CART_EVENTS_PHOTO_CAPTION,
  cartBalanceReminderMessage,
  cartDepositPaidMessage,
  cartFirstEnquiryReply,
  cartInvoiceCaption,
  cartPaidInFullMessage,
  cartPaidInvoiceCaption,
  containsCartEmoji,
  isSimpleCartOpener,
  stripCartWhatsAppCopy,
} from "../cart-booking-copy";

describe("cart WhatsApp copy", () => {
  it("strips emojis and em-dashes from customer copy", () => {
    expect(stripCartWhatsAppCopy("Hi 👋 thanks — see you ☕")).toBe("Hi thanks, see you");
    expect(stripCartWhatsAppCopy("From RM 5.90 / cup\n\nKL and Selangor")).toBe(
      "From RM 5.90 / cup\n\nKL and Selangor",
    );
    expect(containsCartEmoji("Book now 🎉")).toBe(true);
    expect(containsCartEmoji("Book now")).toBe(false);
  });

  it("keeps automated templates short and emoji-free", () => {
    const samples = [
      CART_CLOSING_FALLBACK_REPLY,
      CART_EVENTS_PHOTO_CAPTION,
      cartFirstEnquiryReply({ bookingFormAvailable: true }),
      cartFirstEnquiryReply({ bookingFormAvailable: false }),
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
      expect(sample).not.toContain("—");
      expect(sample).not.toContain("–");
      expect(sample.toLowerCase()).not.toContain("halal-friendly");
    }
    for (const sample of [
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
    ]) {
      expect(sample.split("\n").length).toBeLessThanOrEqual(4);
    }
    expect(CART_CLOSING_FALLBACK_REPLY).toContain("event date");
    expect(CART_CLOSING_FALLBACK_REPLY).toContain("cups");
    expect(CART_CLOSING_FALLBACK_REPLY).not.toMatch(/venue address|cup size|menu notes/i);
  });

  it("uses the official events hero photo and the exact 6-drink cart menu", () => {
    expect(CART_EVENTS_HERO_IMAGE_URL).toBe("https://celsiuscoffee.com/img/events-hero.jpg");
    expect([...CART_EVENT_DRINK_MENU]).toEqual([
      "Black",
      "Latte",
      "Caramel Latte",
      "Hazelnut Latte",
      "Matcha",
      "Chocolate",
    ]);
    expect(CART_EVENTS_PHOTO_CAPTION).toBe("Celsius Coffee Cart\n\nLive espresso bar for your event.");
    expect(CART_EVENTS_PHOTO_CAPTION).not.toMatch(/Vanilla/i);
    expect(CART_EVENTS_PHOTO_CAPTION).not.toContain("—");
  });

  it("keeps the first enquiry reply short, spaced, and pointed at the booking form", () => {
    const withForm = cartFirstEnquiryReply({ bookingFormAvailable: true });
    const withoutForm = cartFirstEnquiryReply({ bookingFormAvailable: false });
    expect(withForm).toContain("Celsius Coffee Cart");
    expect(withForm).toContain("From RM 5.90 / cup");
    expect(withForm).toContain("Tap Book Coffee Cart to start.");
    expect(withForm).toContain("\n\n");
    expect(withForm.split(/\s+/).length).toBeLessThanOrEqual(40);
    expect(withForm).not.toMatch(/Black, Latte|2m x 2m|13A|Shah Alam/i);
    expect(withoutForm).toContain("event date");
    expect(withoutForm).toContain("how many cups");
    expect(isSimpleCartOpener("Hi")).toBe(true);
    expect(isSimpleCartOpener("nak book cart")).toBe(true);
    expect(isSimpleCartOpener("Need 200 cups on 15 Jan")).toBe(false);
  });
});

