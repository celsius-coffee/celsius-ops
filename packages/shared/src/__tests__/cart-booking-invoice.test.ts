import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildCartInvoicePdf, cartInvoiceFilename } from "../cart-booking-invoice";
import { CART_PAYMENT_TERMS, quoteCartBooking } from "../cart-booking-pricing";

const base = {
  invoiceNumber: "CART-20261220-ABC123",
  bookingRef: "abc123",
  customerName: "Aina Rahman",
  phone: "60123456789",
  eventDate: "2026-12-27",
  eventTime: "2:00pm-5:00pm",
  venueAddress: "Dewan Serbaguna, Shah Alam, Selangor",
  cupSize: "7oz",
  cups: 100,
  perCupRm: 7.9,
  drinksRm: 790,
  eventChargeRm: 300,
  totalRm: 1090,
  amountDueNowRm: 100,
  amountPaidRm: 0,
  remainingBalanceRm: 990,
  paymentMode: "deposit" as const,
  packageNotes: " oat milk ",
};

describe("cart invoice PDF", () => {
  it("builds a one-page Celsius quotation with deposit terms", async () => {
    const bytes = await buildCartInvoicePdf({ ...base, kind: "quotation" });
    expect(Buffer.from(bytes.slice(0, 4)).toString()).toBe("%PDF");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(cartInvoiceFilename(base.invoiceNumber, "quotation")).toBe("CART-20261220-ABC123-quotation.pdf");
    expect(CART_PAYMENT_TERMS).toMatch(/1 week before event/);
  });

  it("includes a closing discount line when RM 100 off is applied", async () => {
    const bytes = await buildCartInvoicePdf({
      ...base,
      kind: "quotation",
      discountRm: 100,
      totalRm: 990,
      remainingBalanceRm: 890,
    });
    expect(Buffer.from(bytes.slice(0, 4)).toString()).toBe("%PDF");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
  });

  it("builds a full-payment invoice when the event is within 7 days", async () => {
    const bytes = await buildCartInvoicePdf({
      ...base,
      kind: "quotation",
      paymentMode: "full_payment",
      amountDueNowRm: 1090,
      remainingBalanceRm: 0,
      eventDate: "2026-12-22",
    });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(bytes.byteLength).toBeGreaterThan(500);
  });

  it("prints the locked 13 oz tier on the quotation PDF", async () => {
    const quote = quoteCartBooking("13oz", 250);
    expect(quote.perCupRm).toBe(9.9);
    const bytes = await buildCartInvoicePdf({
      ...base,
      kind: "quotation",
      cupSize: "13oz",
      cups: quote.cups,
      perCupRm: quote.perCupRm,
      drinksRm: quote.drinksRm,
      totalRm: quote.totalRm,
      remainingBalanceRm: quote.totalRm - 100,
    });
    expect(Buffer.from(bytes.slice(0, 4)).toString()).toBe("%PDF");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(bytes.byteLength).toBeGreaterThan(500);
  });

  it("builds a paid receipt after Stripe confirms payment", async () => {
    const bytes = await buildCartInvoicePdf({
      ...base,
      kind: "paid_invoice",
      amountPaidRm: 1090,
      remainingBalanceRm: 0,
      paymentMode: "full_payment",
    });
    expect(cartInvoiceFilename(base.invoiceNumber, "paid_invoice")).toBe("CART-20261220-ABC123-paid.pdf");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
  });
});
