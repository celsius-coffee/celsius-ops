import { describe, expect, it } from "vitest";
import {
  CART_BOOKING_PAGE_URL,
  CART_CLOSING_FALLBACK_REPLY,
  CART_DISCOUNT_HOLD_REPLY,
  CART_EVENT_DRINK_MENU,
  CART_EVENTS_HERO_IMAGE_URL,
  CART_EVENTS_PHOTO_CAPTION,
  CART_CHECKOUT_UNAVAILABLE_REPLY,
  CART_QUOTATION_PAYMENT_TERMS,
  WHATSAPP_REPLY_BUTTON_BODY_MAX,
  buildCartPayCtaBody,
  buildCartQuotationWhatsAppBody,
  cartPayCtaLabel,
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

  it("uses a short first enquiry greeting with no prices", () => {
    const withForm = cartFirstEnquiryReply({ bookingFormAvailable: true });
    const withoutForm = cartFirstEnquiryReply({ bookingFormAvailable: false });
    expect(withForm).toBe("Hi! Thank you for your interest in Celsius Coffee Cart.");
    expect(withForm).not.toMatch(/RM \d/);
    expect(withForm).not.toContain("Tap Get quotation");
    expect(withForm).not.toContain("Kindly fill up the form below");
    expect(withForm).not.toContain(CART_BOOKING_PAGE_URL);
    expect(withForm).not.toContain("—");
    expect(withForm.toLowerCase()).not.toContain("halal-friendly");
    expect(withoutForm).toContain("event date");
    expect(withoutForm).toContain("how many cups");
    expect(withoutForm).not.toMatch(/RM \d/);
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

  it("keeps the quotation short and puts terms on the pay button message", () => {
    const depositQuote = buildCartQuotationWhatsAppBody({
      summary: "Thanks Aina.\n2026-12-27, 2:00 PM, 3 hours\n200 cups, 7 oz, Wedding\nTotal RM 1680.00\nRM 100 deposit locks the date.",
      checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_deposit",
      paymentMode: "deposit",
      amountDueNowRm: 100,
      remainingBalanceRm: 1580,
      venueKnown: true,
    });
    const depositPay = buildCartPayCtaBody({
      paymentMode: "deposit",
      amountDueNowRm: 100,
      remainingBalanceRm: 1580,
    });
    const fullPay = buildCartPayCtaBody({
      paymentMode: "full_payment",
      amountDueNowRm: 1090,
      remainingBalanceRm: 0,
    });
    expect(depositQuote).not.toContain("https://checkout.stripe.com/");
    expect(depositQuote).toContain("Share Location");
    expect(depositQuote).toContain("Adjust");
    expect(depositQuote).not.toContain("Share the venue");
    expect(depositPay).toContain(CART_QUOTATION_PAYMENT_TERMS);
    expect(depositPay).not.toContain("https://checkout.stripe.com/");
    expect(fullPay).toContain(CART_QUOTATION_PAYMENT_TERMS);
    expect(fullPay).toContain("Full payment of RM 1090.00 is due now.");
    expect(cartPayCtaLabel("deposit")).toBe("Pay deposit");
    expect(cartPayCtaLabel("full_payment")).toBe("Pay now");
    expect(cartPayCtaLabel("deposit").length).toBeLessThanOrEqual(20);
    expect(depositQuote.length).toBeLessThanOrEqual(WHATSAPP_REPLY_BUTTON_BODY_MAX);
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
    const body = `${"Quotation ".repeat(120)}\n${CART_QUOTATION_PAYMENT_TERMS}`;
    expect(cartQuotationBodyExceedsWhatsAppLimit(body)).toBe(true);
    expect(body).toContain(CART_QUOTATION_PAYMENT_TERMS);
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
