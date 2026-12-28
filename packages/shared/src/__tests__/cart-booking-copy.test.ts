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
  isCartTypedQuestion,
  isSimpleCartOpener,
  stripCartWhatsAppCopy,
  buildCartShortQuoteBody,
  buildCartDiscountHoldReply,
  buildCartQuoteReminder,
  buildCartDepositReminder,
} from "../cart-booking-copy";
import { quoteCartBooking } from "../cart-booking-pricing";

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
    expect(CART_QUOTATION_PAYMENT_TERMS).toContain("Terms & Conditions");
  });

  it("keeps the quotation short and puts terms on the pay button message", () => {
    const quote = quoteCartBooking("13oz", 100);
    const depositQuote = buildCartShortQuoteBody({ quote });
    const depositPay = buildCartPayCtaBody({
      paymentMode: "deposit",
      amountDueNowRm: 100,
      remainingBalanceRm: 1290,
    });
    const fullPay = buildCartPayCtaBody({
      paymentMode: "full_payment",
      amountDueNowRm: 1090,
      remainingBalanceRm: 0,
    });
    expect(depositQuote).toBe(
      [
        "100 cups (13 oz) at RM 10.90/cup = RM 1090.00",
        "Event charge RM 300.00",
        "Total RM 1390.00",
        "Please review the quotation.",
      ].join("\n\n"),
    );
    expect(depositQuote).not.toContain("deposit");
    expect(depositQuote).not.toContain("Share Location");
    expect(depositPay).toContain("Terms & Conditions");
    expect(depositPay).toContain("- Deposit to lock the booking: RM 100.00 (non-refundable).");
    expect(depositPay).toContain("- Remaining balance: RM 1290.00, due 1 week before the event.");
    expect(depositPay).not.toContain("https://checkout.stripe.com/");
    expect(fullPay).toContain("Terms & Conditions");
    expect(fullPay).toContain("Full payment to lock the booking: RM 1090.00");
    expect(cartPayCtaLabel("deposit")).toBe("Pay deposit");
    expect(cartPayCtaLabel("full_payment")).toBe("Pay now");
    expect(cartPayCtaLabel("deposit").length).toBeLessThanOrEqual(20);
    expect(depositQuote.length).toBeLessThanOrEqual(WHATSAPP_REPLY_BUTTON_BODY_MAX);
  });

  it("matches the mockup reminder, discount, and deposit-paid copy", () => {
    expect(
      buildCartDiscountHoldReply({ customerName: "Aina Rahman", totalRm: 1390, eventDate: "2027-01-16" }),
    ).toBe(
      [
        "Thank you for asking, Aina. RM 1,390.00 is our best rate for your event on 16 Jan, and it includes the barista, cart and setup.",
        "",
        "Tap Proceed to continue, or Adjust if you would like to change the cup count or cup size.",
      ].join("\n"),
    );
    expect(buildCartQuoteReminder({ customerName: "Aina", eventDate: "2027-01-16" })).toBe(
      [
        "Hi Aina, just checking in on your coffee cart quotation for 16 Jan 2027.",
        "",
        "Tap Proceed to continue, or Adjust if you would like to change a detail.",
      ].join("\n"),
    );
    expect(
      buildCartQuoteReminder({ customerName: "Aina", eventDate: "2027-01-16", quote: quoteCartBooking("13oz", 50) }),
    ).toContain("the same booking in 7 oz cups is RM 1090.00.");
    expect(buildCartQuoteReminder({ quote: quoteCartBooking("7oz", 50) })).not.toContain("7 oz");
    expect(
      buildCartDepositReminder({
        customerName: "Aina",
        eventDate: "2027-01-16",
        paymentMode: "deposit",
        amountDueNowRm: 100,
      }),
    ).toBe(
      ["Hi Aina, your date on 16 Jan 2027 is not locked yet.", "", "Pay the RM 100.00 deposit to confirm your booking."].join(
        "\n",
      ),
    );
    expect(cartDepositPaidMessage({ remainingRm: 1290, eventDate: "2027-01-16" })).toBe(
      [
        "Payment received. Your Celsius coffee cart date is locked with the RM 100 deposit.",
        "",
        "The remaining balance of RM 1290.00 is due 1 week before the event on 16 Jan 2027.",
        "",
        "Your deposit receipt is below.",
      ].join("\n"),
    );
    expect(cartDepositPaidMessage({ remainingRm: 1290, drinksChosen: false })).toContain("You have not chosen your drinks yet.");
    expect(cartDepositPaidMessage({ remainingRm: 1290, drinksChosen: true })).not.toContain("drinks");
    expect(isCartTypedQuestion("Boleh murah lagi ke")).toBe(true);
    expect(isCartDiscountRequest("Boleh murah lagi ke")).toBe(true);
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
    expect(CART_DISCOUNT_HOLD_REPLY).toContain("Proceed");
    expect(CART_DISCOUNT_HOLD_REPLY).toContain("Adjust");
    expect(CART_DISCOUNT_HOLD_REPLY).not.toContain("—");
  });
});
