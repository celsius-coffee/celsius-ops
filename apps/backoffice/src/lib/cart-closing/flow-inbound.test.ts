import { beforeEach, describe, expect, it, vi } from "vitest";

const db = {
  thread: {
    id: "thread-1",
    collected: {} as Record<string, unknown>,
    customerName: null as string | null,
    status: "open",
  },
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    cartBookingThread: {
      update: vi.fn(async ({ data }: { data: { collected?: Record<string, unknown>; customerName?: string; status?: string } }) => {
        db.thread = {
          ...db.thread,
          collected: data.collected ?? db.thread.collected,
          customerName: data.customerName ?? db.thread.customerName,
          status: data.status ?? db.thread.status,
        };
        return db.thread;
      }),
    },
  },
}));

vi.mock("@/lib/whatsapp-store", () => ({
  recordOutboundMessage: vi.fn(async () => "out-1"),
}));

vi.mock("./checkout", () => ({
  createCartCheckoutLink: vi.fn(async (input: { cups: number; cupSize: string; eventDate: string }) => {
    const { planCartPayment } = await import("@celsius/shared");
    const plan = planCartPayment(input.cupSize as "7oz" | "13oz", input.cups, input.eventDate, new Date("2026-12-20T02:00:00.000Z"));
    return {
      checkoutUrl: "https://checkout.stripe.com/test",
      bookingId: "booking-1",
      depositRm: plan.depositRm,
      paymentMode: plan.mode,
      unitAmountSen: plan.unitAmountSen,
      amountDueNowRm: plan.amountDueNowRm,
      remainingBalanceRm: plan.remainingBalanceRm,
      totalRm: plan.totalRm,
      invoiceNumber: "CART-TEST",
    };
  }),
  fetchCartInvoicePdf: vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), filename: "invoice.pdf" })),
}));

vi.mock("@celsius/shared", async () => {
  const actual = await vi.importActual<typeof import("@celsius/shared")>("@celsius/shared");
  return {
    ...actual,
    sendWhatsAppCloudPdf: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.pdf" })),
    sendWhatsAppCloudLocationRequest: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.loc" })),
    sendWhatsAppCloudFlow: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.flow" })),
  };
});

import { sendWhatsAppCloudFlow, sendWhatsAppCloudLocationRequest } from "@celsius/shared";
import { createCartCheckoutLink } from "./checkout";
import {
  handleCartBookingFlowReply,
  handleCartBookingLocationPin,
  handleCartTypedVenueIfAwaiting,
} from "./flow-inbound";
import { sendCartBookingFlowMessage } from "./interactive";

const checkout = vi.mocked(createCartCheckoutLink);
const locationSend = vi.mocked(sendWhatsAppCloudLocationRequest);
const flowSend = vi.mocked(sendWhatsAppCloudFlow);

describe("cart booking Flow nfm_reply and location pin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.thread = { id: "thread-1", collected: {}, customerName: null, status: "open" };
    delete process.env.WHATSAPP_CART_BOOKING_FLOW_ID;
  });

  it("sends the server quotation immediately when the Flow is submitted", async () => {
    const result = await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify({
        customer_name: "Aina Rahman",
        event_date: "2026-12-27",
        start_time: "14:00",
        event_types: "wedding",
        cup_size: "7oz",
        estimated_cups: "200",
        totalRm: 12,
      }),
    });

    expect(checkout).not.toHaveBeenCalled();
    expect(result.reply).toContain("Quotation");
    expect(result.reply).toContain("RM 100 deposit locks the date today.");
    expect(result.reply).toContain("\n\n");
    expect(result.reply).not.toContain("RM 12");
    expect(result.reply).not.toContain("—");
    expect(result.reply.toLowerCase()).not.toContain("halal-friendly");
    expect(result.sendLocationRequest).toBe(true);
    expect(locationSend).toHaveBeenCalled();
  });

  it("sends the native Send location button when the Flow has no venue", async () => {
    const result = await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify({
        customer_name: "Aina Rahman",
        event_date: "2026-12-22",
        start_time: "10:00",
        duration: "2 hours",
        cup_size: "13oz",
        cups: "100",
        notes: "",
      }),
    });

    expect(checkout).not.toHaveBeenCalled();
    expect(locationSend).toHaveBeenCalled();
    expect(result.sendLocationRequest).toBe(true);
    expect(db.thread.collected.awaitingVenue).toBe(true);
    expect(result.reply).toMatch(/Send location|venue/i);
  });

  it("stores an inbound location pin and issues checkout when details are complete", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      eventTime: "2:00 PM, 3 hours",
      cupSize: "7oz",
      cups: 200,
      packageNotes: "none",
      awaitingVenue: true,
    };

    const result = await handleCartBookingLocationPin({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: db.thread.collected,
      pin: {
        latitude: 3.0738,
        longitude: 101.5183,
        name: "Shah Alam Convention Centre",
        address: "Seksyen 14, Shah Alam",
      },
    });

    expect(String(db.thread.collected.location)).toContain("https://maps.google.com/?q=3.0738,101.5183");
    expect(checkout).toHaveBeenCalled();
    expect(result.reply).toContain("Venue pin saved");
    expect(result.reply).toContain("checkout.stripe.com");
  });

  it("accepts a typed venue address after the Flow asked for a pin", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      eventTime: "2:00 PM, 3 hours",
      cupSize: "7oz",
      cups: 200,
      packageNotes: "none",
      awaitingVenue: true,
    };
    const result = await handleCartTypedVenueIfAwaiting({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: db.thread.collected,
      text: "Dewan Serbaguna Shah Alam, Seksyen 14",
    });
    expect(result.handled).toBe(true);
    expect(checkout).toHaveBeenCalled();
  });

  it("falls back when WHATSAPP_CART_BOOKING_FLOW_ID is unset", async () => {
    const sent = await sendCartBookingFlowMessage({
      to: "60123456789",
      from: "601154595369",
    });
    expect(sent.ok).toBe(false);
    expect(sent.error).toMatch(/not configured/i);
    expect(flowSend).not.toHaveBeenCalled();
  });

  it("sends the published Flow when WHATSAPP_CART_BOOKING_FLOW_ID is set", async () => {
    process.env.WHATSAPP_CART_BOOKING_FLOW_ID = "flow-123";
    const sent = await sendCartBookingFlowMessage({
      to: "60123456789",
      from: "601154595369",
    });
    expect(sent.ok).toBe(true);
    expect(flowSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        flowId: "flow-123",
        cta: "Book Coffee Cart",
        screen: "DETAILS",
      }),
    );
  });
});
