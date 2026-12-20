import {
  expectedCartCheckout,
  missingCartBookingFields,
  parseCartEventDate,
  type CartCupSize,
  type CartPaymentMode,
} from "@celsius/shared";

const ORDER_BASE = (
  process.env.ORDER_APP_BASE_URL ||
  process.env.ORDER_BASE_URL ||
  "https://order.celsiuscoffee.com"
).replace(/\/$/, "");

export async function createCartCheckoutLink(input: {
  phone: string;
  customerName?: string | null;
  eventDate?: string | null;
  eventTime?: string | null;
  location?: string | null;
  cupSize: CartCupSize;
  cups: number;
  packageNotes?: string | null;
  discountRm?: number | null;
  branding?: boolean | null;
}): Promise<{
  checkoutUrl: string;
  bookingId: string;
  depositRm: number;
  paymentMode: CartPaymentMode;
  unitAmountSen: number;
  amountDueNowRm: number;
  remainingBalanceRm: number;
  totalRm: number;
  invoiceNumber: string;
}> {
  const missing = missingCartBookingFields(input);
  if (missing.length) {
    throw new Error(`Missing details before checkout: ${missing.join(", ")}`);
  }
  const eventDate = parseCartEventDate(input.eventDate);
  if (!eventDate) throw new Error("Event date must be a real calendar date (YYYY-MM-DD).");

  const expected = expectedCartCheckout({
    cupSize: input.cupSize,
    cups: input.cups,
    eventDate,
    discountRm: input.discountRm,
    branding: input.branding,
  });

  const secret = process.env.CRON_SECRET;
  if (!secret) {
    throw new Error("CRON_SECRET is not set, so the booking checkout API cannot be called.");
  }
  const res = await fetch(`${ORDER_BASE}/api/bookings/checkout`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${secret}`,
    },
    body: JSON.stringify({
      ...input,
      eventDate,
      paymentMode: expected.paymentMode,
      unit_amount: expected.unitAmountSen,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    checkoutUrl?: string;
    bookingId?: string;
    depositRm?: number;
    paymentMode?: CartPaymentMode;
    unit_amount?: number;
    amountDueNowRm?: number;
    remainingBalanceRm?: number;
    totalRm?: number;
    invoiceNumber?: string;
    error?: string;
  };
  if (!res.ok || !json.checkoutUrl || !json.bookingId) {
    throw new Error(json.error || `Booking checkout failed (HTTP ${res.status})`);
  }
  if (json.paymentMode !== expected.paymentMode || json.unit_amount !== expected.unitAmountSen) {
    throw new Error("Checkout payment mode or amount did not match the locked pricing table");
  }
  return {
    checkoutUrl: json.checkoutUrl,
    bookingId: json.bookingId,
    depositRm: json.depositRm ?? expected.plan.depositRm,
    paymentMode: expected.paymentMode,
    unitAmountSen: expected.unitAmountSen,
    amountDueNowRm: json.amountDueNowRm ?? expected.plan.amountDueNowRm,
    remainingBalanceRm: json.remainingBalanceRm ?? expected.plan.remainingBalanceRm,
    totalRm: json.totalRm ?? expected.plan.totalRm,
    invoiceNumber: json.invoiceNumber ?? "",
  };
}

export async function fetchCartInvoicePdf(bookingId: string): Promise<{ bytes: Uint8Array; filename: string }> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    throw new Error("CRON_SECRET is not set, so the booking invoice API cannot be called.");
  }
  const res = await fetch(
    `${ORDER_BASE}/api/bookings/invoice?bookingId=${encodeURIComponent(bookingId)}`,
    { headers: { Authorization: `Bearer ${secret}` } },
  );
  if (!res.ok) {
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(json.error || `Invoice download failed (HTTP ${res.status})`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const disposition = res.headers.get("content-disposition") || "";
  const match = disposition.match(/filename="([^"]+)"/);
  return { bytes: buf, filename: match?.[1] || `cart-invoice-${bookingId.slice(0, 8)}.pdf` };
}
