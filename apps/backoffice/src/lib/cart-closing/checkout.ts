import { CART_DEPOSIT_RM, type CartCupSize } from "@celsius/shared";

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
}): Promise<{ checkoutUrl: string; bookingId: string; depositRm: number }> {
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
    body: JSON.stringify(input),
  });
  const json = (await res.json().catch(() => ({}))) as {
    checkoutUrl?: string;
    bookingId?: string;
    depositRm?: number;
    error?: string;
  };
  if (!res.ok || !json.checkoutUrl || !json.bookingId) {
    throw new Error(json.error || `Booking checkout failed (HTTP ${res.status})`);
  }
  if (json.depositRm !== CART_DEPOSIT_RM) {
    throw new Error("Checkout deposit was not the locked RM 100 amount");
  }
  return { checkoutUrl: json.checkoutUrl, bookingId: json.bookingId, depositRm: json.depositRm };
}
