import { describe, expect, it } from "vitest";
import {
  CART_BOOKING_PAGE_URL,
  CART_CLOSING_FALLBACK_REPLY,
  CART_DISCOUNT_HOLD_REPLY,
  CART_EVENT_DRINK_MENU,
  CART_EVENTS_HERO_IMAGE_URL,
  CART_EVENTS_PHOTO_CAPTION,
  CART_CHECKOUT_UNAVAILABLE_REPLY,
  CART_OPENING_PRICE_LINE,
  CART_QUOTATION_PAYMENT_TERMS,
  WHATSAPP_REPLY_BUTTON_BODY_MAX,
  buildCartQuotationWhatsAppBody,
  cartQuotationBodyExceedsWhatsAppLimit,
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

  it("uses the approved first enquiry greeting and accurate opening prices", () => {
    const withForm = cartFirstEnquiryReply({ bookingFormAvailable: true });
    const withoutForm = cartFirstEnquiryReply({ bookingFormAvailable: false });
    expect(withForm).toContain("Hi! Thank you for your interest in Celsius Coffee Cart.");
    expect(withForm).toContain("Live espresso bar for weddings, corporate, and private events in KL & Selangor.");
    expect(withForm).toContain(CART_OPENING_PRICE_LINE);
    expect(withForm).toContain("RM 7.90 / cup");
    expect(withForm).toContain("RM 6.90 from 200 cups");
    expect(withForm).toContain("RM 5.90 from 300 cups");
    expect(withForm).not.toContain("From RM 5.90 / cup");
    expect(withForm).not.toContain("Kindly fill up the form below");
    expect(withForm).not.toContain(CART_BOOKING_PAGE_URL);
    expect(withForm).toContain("\n\n");
    expect(withForm).not.toContain("—");
    expect(withForm.toLowerCase()).not.toContain("halal-friendly");
    expect(withoutForm).toContain("event date");
    expect(withoutForm).toContain("how many cups");
    expect(withoutForm).toContain(CART_BOOKING_PAGE_URL);
    expect(isSimpleCartOpener("Hi")).toBe(true);
    expect(isSimpleCartOpener("nak book cart")).toBe(true);
    expect(isSimpleCartOpener("Need 200 cups on 15 Jan")).toBe(false);
    expect(CART_QUOTATION_PAYMENT_TERMS).toBe(
      [
        "Terms & Conditions",
        "- The deposit is non-refundable.",
        "- The event date cannot be changed.",
        "- By proceeding with payment, you agree to these terms.",
      ].join("\n"),
    );
  });

  it("puts the exact payment terms directly above the payment link", () => {
    const checkoutUrl = "https://checkout.stripe.com/c/pay/cs_test_deposit";
    const deposit = buildCartQuotationWhatsAppBody({
      summary: "Thanks Aina.\n\nQuotation\n\n2026-12-27, 2:00 PM, 3 hours.\n200 cups, 7 oz.\n\nRM 100 deposit locks the date today.",
      checkoutUrl,
      paymentMode: "deposit",
      amountDueNowRm: 100,
      remainingBalanceRm: 1580,
      invoiceNumber: "CART-TEST",
      pdfSent: true,
    });
    const full = buildCartQuotationWhatsAppBody({
      summary: "Thanks Aina.\n\nQuotation\n\n2026-12-22, 2:00 PM, 2 hours.\n100 cups, 7 oz.\n\nFull payment is required because the event is within 7 days.",
      checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_full",
      paymentMode: "full_payment",
      amountDueNowRm: 1090,
      remainingBalanceRm: 0,
      invoiceNumber: "CART-TEST",
      pdfSent: true,
    });
    for (const body of [deposit, full]) {
      expect(body).toContain(CART_QUOTATION_PAYMENT_TERMS);
      expect(body.indexOf(CART_QUOTATION_PAYMENT_TERMS)).toBeGreaterThan(-1);
      expect(body.indexOf(CART_QUOTATION_PAYMENT_TERMS) + CART_QUOTATION_PAYMENT_TERMS.length + 1).toBe(body.indexOf("https://checkout.stripe.com/"));
      expect(body).toContain("Adjust");
      expect(body).toContain("Share Location");
      expect(body).not.toContain("Proceed Booking");
      expect(cartQuotationBodyExceedsWhatsAppLimit(body)).toBe(false);
      expect(body.length).toBeLessThanOrEqual(WHATSAPP_REPLY_BUTTON_BODY_MAX);
    }
    expect(deposit).toContain("Pay the RM 100.00 deposit with the link above.");
    expect(full).toContain("Pay RM 1090.00 in full with the link above.");
  });

  it("keeps raw checkout errors out of the customer quotation", () => {
    const body = buildCartQuotationWhatsAppBody({
      summary: "Thanks Aina.\n\nQuotation",
      checkoutError: "Unauthorized",
    });
    expect(body).toContain(CART_CHECKOUT_UNAVAILABLE_REPLY);
    expect(body).not.toContain("Unauthorized");
    expect(body).not.toContain("Stripe");
  });

  it("does not shorten the terms when a quotation body would exceed WhatsApp's limit", () => {
    const longUrl = `https://checkout.stripe.com/c/pay/${"x".repeat(1200)}`;
    const body = buildCartQuotationWhatsAppBody({
      summary: "Thanks Aina.\n\nQuotation",
      checkoutUrl: longUrl,
      paymentMode: "deposit",
      amountDueNowRm: 100,
      remainingBalanceRm: 990,
      invoiceNumber: "CART-TEST",
      pdfSent: true,
    });
    expect(cartQuotationBodyExceedsWhatsAppLimit(body)).toBe(true);
    expect(body).toContain(CART_QUOTATION_PAYMENT_TERMS);
    expect(body.indexOf(CART_QUOTATION_PAYMENT_TERMS) + CART_QUOTATION_PAYMENT_TERMS.length + 1).toBe(body.indexOf(longUrl));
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
