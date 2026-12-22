import { describe, expect, it } from "vitest";
import {
  CART_BOOKING_PAGE_URL,
  CART_CLOSING_FALLBACK_REPLY,
  CART_DISCOUNT_HOLD_REPLY,
  CART_EVENT_DRINK_MENU,
  CART_EVENTS_HERO_IMAGE_URL,
  CART_EVENTS_PHOTO_CAPTION,
  CART_PROCEED_BOOKING_CTA,
  cartBalanceReminderMessage,
  cartDepositPaidMessage,
  cartFirstEnquiryReply,
  cartInvoiceCaption,
  cartPaidInFullMessage,
  cartPaidInvoiceCaption,
  containsCartEmoji,
  isCartDiscountRequest,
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
      CART_DISCOUNT_HOLD_REPLY,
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
    expect(CART_BOOKING_PAGE_URL).toBe("https://celsiuscoffee.com/events");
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

  it("uses the approved first enquiry greeting, booking page, and form CTA", () => {
    const withForm = cartFirstEnquiryReply({ bookingFormAvailable: true });
    const withoutForm = cartFirstEnquiryReply({ bookingFormAvailable: false });
    expect(withForm).toContain("Hi! Thank you for your interest in Celsius Coffee Cart.");
    expect(withForm).toContain("Live espresso bar for weddings, corporate, and private events in KL & Selangor.");
    expect(withForm).toContain("From RM 5.90 / cup (RM 300 event setup, RM 100 deposit to lock the date).");
    expect(withForm).toContain("Kindly fill up the form below for us to give you a quotation:");
    expect(withForm).toContain(CART_BOOKING_PAGE_URL);
    expect(withForm).toContain("\n\n");
    expect(withForm).not.toContain("—");
    expect(withForm.toLowerCase()).not.toContain("halal-friendly");
    expect(withoutForm).toContain("event date");
    expect(withoutForm).toContain("how many cups");
    expect(isSimpleCartOpener("Hi")).toBe(true);
    expect(isSimpleCartOpener("nak book cart")).toBe(true);
    expect(isSimpleCartOpener("Need 200 cups on 15 Jan")).toBe(false);
    expect(CART_PROCEED_BOOKING_CTA).toBe("Proceed Booking");
    expect(CART_PROCEED_BOOKING_CTA.length).toBeLessThanOrEqual(20);
  });

  it("holds firm on discount requests and points to Adjust", () => {
    expect(isCartDiscountRequest("Can you give a discount?")).toBe(true);
    expect(isCartDiscountRequest("boleh kurang sikit?")).toBe(true);
    expect(isCartDiscountRequest("change to 150 cups")).toBe(false);
    expect(CART_DISCOUNT_HOLD_REPLY).toContain("best event rate");
    expect(CART_DISCOUNT_HOLD_REPLY).toContain("Adjust");
    expect(CART_DISCOUNT_HOLD_REPLY).not.toContain("—");
  });
});
