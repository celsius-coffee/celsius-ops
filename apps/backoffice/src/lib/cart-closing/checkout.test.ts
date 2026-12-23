import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@celsius/shared", async () => {
  const actual = await vi.importActual<typeof import("@celsius/shared")>("@celsius/shared");
  return actual;
});

import { expectedCartCheckout } from "@celsius/shared";
import { createCartCheckoutLink, fetchCartInvoicePdf, orderAppCronSecret } from "./checkout";

const CHECKOUT_INPUT = {
  phone: "60123456789",
  customerName: "Aina Rahman",
  eventDate: "2027-01-13",
  eventTime: "2:00 PM, 3 hours",
  location: "Venue to be confirmed",
  cupSize: "7oz" as const,
  cups: 100,
  packageNotes: "none",
};

function checkoutResponse() {
  const expected = expectedCartCheckout({
    cupSize: CHECKOUT_INPUT.cupSize,
    cups: CHECKOUT_INPUT.cups,
    eventDate: CHECKOUT_INPUT.eventDate,
  });
  return {
    checkoutUrl: "https://checkout.stripe.com/test",
    bookingId: "booking-1",
    paymentMode: expected.paymentMode,
    unit_amount: expected.unitAmountSen,
    amountDueNowRm: expected.plan.amountDueNowRm,
    remainingBalanceRm: expected.plan.remainingBalanceRm,
    totalRm: expected.plan.totalRm,
    invoiceNumber: "CART-TEST",
  };
}

const ORIGINAL_ENV = { ...process.env };

describe("order app cron secret for cart checkout and invoice", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
    delete process.env.ORDER_APP_CRON_SECRET;
    delete process.env.CRON_SECRET;
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    vi.unstubAllGlobals();
  });

  it("prefers ORDER_APP_CRON_SECRET and falls back to CRON_SECRET", () => {
    process.env.CRON_SECRET = "backoffice-cron";
    expect(orderAppCronSecret()).toBe("backoffice-cron");
    process.env.ORDER_APP_CRON_SECRET = "order-app-cron";
    expect(orderAppCronSecret()).toBe("order-app-cron");
  });

  it("sends ORDER_APP_CRON_SECRET to the order checkout API when set", async () => {
    process.env.CRON_SECRET = "backoffice-cron";
    process.env.ORDER_APP_CRON_SECRET = "order-app-cron";
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => checkoutResponse(),
    });

    await createCartCheckoutLink(CHECKOUT_INPUT);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, { headers: { Authorization: string } }];
    expect(init.headers.Authorization).toBe("Bearer order-app-cron");
  });

  it("falls back to CRON_SECRET for checkout when ORDER_APP_CRON_SECRET is unset", async () => {
    process.env.CRON_SECRET = "shared-cron";
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => checkoutResponse(),
    });

    await createCartCheckoutLink(CHECKOUT_INPUT);

    const [, init] = fetchMock.mock.calls[0] as [string, { headers: { Authorization: string } }];
    expect(init.headers.Authorization).toBe("Bearer shared-cron");
  });

  it("sends ORDER_APP_CRON_SECRET to the order invoice API when set", async () => {
    process.env.CRON_SECRET = "backoffice-cron";
    process.env.ORDER_APP_CRON_SECRET = "order-app-cron";
    fetchMock.mockResolvedValue({
      ok: true,
      headers: { get: () => 'attachment; filename="invoice.pdf"' },
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    });

    await fetchCartInvoicePdf("booking-1");
    const [, init] = fetchMock.mock.calls[0] as [string, { headers: { Authorization: string } }];
    expect(init.headers.Authorization).toBe("Bearer order-app-cron");
  });
});
