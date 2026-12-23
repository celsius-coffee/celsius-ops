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
    cartBooking: {
      updateMany: vi.fn(async () => ({ count: 1 })),
      findFirst: vi.fn(async () => null),
    },
  },
}));

vi.mock("@/lib/whatsapp-store", () => ({
  recordOutboundMessage: vi.fn(async () => "out-1"),
}));

vi.mock("./checkout", () => ({
  createCartCheckoutLink: vi.fn(async (input: { cups: number; cupSize: string; eventDate: string; location?: string | null }) => {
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
    sendWhatsAppCloudCtaUrl: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.cta" })),
    sendWhatsAppCloudReplyButtons: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.btn" })),
    sendWhatsAppCloudImage: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.img" })),
    sendWhatsAppCloudText: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.txt" })),
  };
});

import {
  sendWhatsAppCloudCtaUrl,
  sendWhatsAppCloudFlow,
  sendWhatsAppCloudImage,
  sendWhatsAppCloudLocationRequest,
  sendWhatsAppCloudReplyButtons,
} from "@celsius/shared";
import { prisma } from "@/lib/prisma";
import { createCartCheckoutLink } from "./checkout";
import {
  handleCartBookingFlowReply,
  handleCartBookingLocationPin,
  handleCartClosingButton,
  handleCartQuoteFollowUpText,
  handleCartTypedVenueIfAwaiting,
} from "./flow-inbound";
import { sendCartBookingFlowMessage } from "./interactive";
import { sendCartFirstEnquiry } from "./first-reply";

const checkout = vi.mocked(createCartCheckoutLink);
const locationSend = vi.mocked(sendWhatsAppCloudLocationRequest);
const flowSend = vi.mocked(sendWhatsAppCloudFlow);
const ctaSend = vi.mocked(sendWhatsAppCloudCtaUrl);
const buttonSend = vi.mocked(sendWhatsAppCloudReplyButtons);
const imageSend = vi.mocked(sendWhatsAppCloudImage);

const FLOW_SUBMIT = {
  customer_name: "Aina Rahman",
  event_date: "2026-12-27",
  start_time: "14:00",
  event_types: "wedding",
  cup_size: "7oz",
  estimated_cups: "200",
  venue_address: "Dewan Serbaguna, Shah Alam, Selangor",
  totalRm: 12,
};

describe("cart booking Flow nfm_reply and closing loop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.cartBooking.findFirst).mockResolvedValue(null as never);
    db.thread = { id: "thread-1", collected: {}, customerName: null, status: "open" };
    process.env.WHATSAPP_CART_BOOKING_FLOW_ID = "flow-123";
  });

  it("sends one opening Flow message with a short greeting and Get quotation", async () => {
    await sendCartFirstEnquiry({
      to: "60123456789",
      from: "601154595369",
      replyToWaId: "wamid.in",
    });
    expect(imageSend).not.toHaveBeenCalled();
    expect(flowSend).toHaveBeenCalledTimes(1);
    expect(flowSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        flowId: "flow-123",
        cta: "Get quotation",
        screen: "DETAILS",
        body: "Hi! Thank you for your interest in Celsius Coffee Cart.",
        headerImageUrl: "https://celsiuscoffee.com/img/events-hero.jpg",
      }),
    );
    const body = String(flowSend.mock.calls[0]?.[1]?.body ?? "");
    expect(body).not.toMatch(/RM \d/);
    expect(body).not.toContain("Tap Get quotation");
  });

  it("creates Stripe Checkout on Flow submit and sends a trimmed quotation with location buttons, then a Pay deposit CTA", async () => {
    const result = await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify(FLOW_SUBMIT),
    });

    expect(checkout).toHaveBeenCalledTimes(1);
    expect(checkout.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        location: "Dewan Serbaguna, Shah Alam, Selangor",
        cups: 200,
        cupSize: "7oz",
      }),
    );
    expect(buttonSend).toHaveBeenCalledTimes(1);
    expect(buttonSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        buttons: [
          { id: "cart_adjust", title: "Adjust" },
          { id: "cart_share_location", title: "Share Location" },
        ],
      }),
    );
    const quoteBody = String(buttonSend.mock.calls[0]?.[1]?.body ?? "");
    expect(quoteBody).toContain("Wedding");
    expect(quoteBody).toContain("Dewan Serbaguna, Shah Alam, Selangor");
    expect(quoteBody).toContain("Share Location");
    expect(quoteBody).not.toContain("Share the venue");
    expect(buttonSend.mock.calls[0]?.[1]?.buttons).toEqual([
      { id: "cart_adjust", title: "Adjust" },
      { id: "cart_share_location", title: "Share Location" },
    ]);
    expect(quoteBody).not.toContain("https://checkout.stripe.com/test");
    expect(quoteBody).not.toContain("Proceed Booking");
    expect(ctaSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        displayText: "Pay deposit",
        url: "https://checkout.stripe.com/test",
        body: expect.stringContaining("Terms & Conditions"),
      }),
    );
    const payBody = String(ctaSend.mock.calls[0]?.[1]?.body ?? "");
    expect(payBody).toContain("- The deposit is non-refundable.");
    expect(payBody).toContain("- The event date cannot be changed.");
    expect(payBody).not.toContain("https://checkout.stripe.com/test");
    expect(locationSend).not.toHaveBeenCalled();
    expect(result.checkoutUrl).toBe("https://checkout.stripe.com/test");
    expect(result.reply).toBe("");
    expect(result.reply).not.toContain("RM 12");
    expect(db.thread.collected.checkoutUrl).toBe("https://checkout.stripe.com/test");
    expect(db.thread.collected.quoteSent).toBe(true);
    expect(db.thread.status).toBe("awaiting_deposit");
    expect(checkout.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ discountRm: 0 }));
  });

  it("puts the payment terms on the Pay deposit CTA for a deposit quotation", async () => {
    await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify(FLOW_SUBMIT),
    });
    const payBody = String(ctaSend.mock.calls[0]?.[1]?.body ?? "");
    expect(payBody).toContain("Terms & Conditions\n- The deposit is non-refundable.\n- The event date cannot be changed.\n- By proceeding with payment, you agree to these terms.");
    expect(ctaSend.mock.calls[0]?.[1]?.displayText).toBe("Pay deposit");
    expect(String(buttonSend.mock.calls[0]?.[1]?.body ?? "")).toContain("RM 100 deposit locks the date.");
  });

  it("puts the payment terms on the Pay now CTA for a full-payment quotation within 7 days", async () => {
    await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify({ ...FLOW_SUBMIT, event_date: "2026-12-22" }),
    });
    expect(buttonSend).toHaveBeenCalledTimes(1);
    expect(ctaSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({ displayText: "Pay now", url: "https://checkout.stripe.com/test" }),
    );
    const payBody = String(ctaSend.mock.calls[0]?.[1]?.body ?? "");
    expect(payBody).toContain("Terms & Conditions");
    expect(payBody).toContain("Full payment of RM ");
    expect(String(buttonSend.mock.calls[0]?.[1]?.body ?? "")).toContain("Full payment is due now.");
    expect(db.thread.status).toBe("awaiting_full_payment");
  });

  it("sets the thread to awaiting_full_payment when the event is within 7 days", async () => {
    await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify({ ...FLOW_SUBMIT, event_date: "2026-12-22" }),
    });
    expect(db.thread.status).toBe("awaiting_full_payment");
    expect(checkout).toHaveBeenCalledTimes(1);
    expect(ctaSend).toHaveBeenCalledTimes(1);
    expect(buttonSend).toHaveBeenCalledTimes(1);
  });

  it("does not create another quote or payment link when the booking is already paid", async () => {
    vi.mocked(prisma.cartBooking.findFirst).mockResolvedValue({
      status: "PAID_IN_FULL",
      paymentType: "full_payment",
    } as never);
    const result = await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: { quoteSent: true, checkoutUrl: "https://checkout.stripe.com/old" },
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify(FLOW_SUBMIT),
    });
    expect(checkout).not.toHaveBeenCalled();
    expect(ctaSend).not.toHaveBeenCalled();
    expect(result.reply).toMatch(/already confirmed and paid/i);
    expect(result.reply).toMatch(/team will help/i);

    const adjust = await handleCartClosingButton({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      buttonId: "cart_adjust",
      buttonTitle: "Adjust",
    });
    expect(adjust.reply).toMatch(/already confirmed and paid/i);
    expect(flowSend).not.toHaveBeenCalled();
  });

  it("quotes 500 cups at 500 and 50 cups as the 100-cup minimum", async () => {
    await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify({ ...FLOW_SUBMIT, estimated_cups: "500" }),
    });
    expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ cups: 500, discountRm: 0 }));
    const fiveBody = String(buttonSend.mock.calls[0]?.[1]?.body ?? "");
    expect(fiveBody).toContain("500 cups");
    expect(fiveBody).not.toContain("300 cups");

    vi.clearAllMocks();
    vi.mocked(prisma.cartBooking.findFirst).mockResolvedValue(null as never);
    await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify({ ...FLOW_SUBMIT, estimated_cups: "50" }),
    });
    expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ cups: 100 }));
    expect(String(buttonSend.mock.calls[0]?.[1]?.body ?? "")).toContain("Minimum package is 100 cups.");
  });

  it("still quotes when an older published Flow omits the venue field", async () => {
    const { venue_address: _venue, ...withoutVenue } = FLOW_SUBMIT;
    await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify(withoutVenue),
    });
    expect(checkout).toHaveBeenCalledWith(
      expect.objectContaining({ location: "Venue to be confirmed" }),
    );
    expect(String(buttonSend.mock.calls[0]?.[1]?.body ?? "")).toContain("Share the venue");
  });

  it("still creates checkout when an older Flow payload already includes a venue", async () => {
    const result = await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60109335369",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify({
        venue_address: "Setia Eco Glades",
        customer_name: "Ammar",
        start_time: "13:00",
        cup_size: "7oz",
        event_date: "2027-01-13",
        event_types: ["private_party"],
        estimated_cups: "300",
      }),
    });
    expect(checkout).toHaveBeenCalled();
    expect(ctaSend).toHaveBeenCalledTimes(1);
    expect(buttonSend).toHaveBeenCalledTimes(1);
    expect(result.checkoutUrl).toBe("https://checkout.stripe.com/test");
  });

  it("does not silently skip checkout when the payment link cannot be created", async () => {
    checkout.mockRejectedValueOnce(new Error("CRON_SECRET is not set, so the booking checkout API cannot be called."));
    const result = await handleCartBookingFlowReply({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: {},
      now: new Date("2026-12-20T02:00:00.000Z"),
      responseJson: JSON.stringify(FLOW_SUBMIT),
    });
    expect(ctaSend).not.toHaveBeenCalled();
    expect(result.checkoutUrl).toBeNull();
    expect(result.reply).toBe("");
    expect(buttonSend).toHaveBeenCalledTimes(1);
    const failBody = String(buttonSend.mock.calls[0]?.[1]?.body ?? "");
    expect(failBody).toContain("Thanks Aina Rahman.");
    expect(failBody).toContain("The payment link could not be created yet. We will follow up shortly.");
    expect(failBody).not.toContain("CRON_SECRET");
    expect(failBody).not.toContain("Unauthorized");
    expect(failBody).not.toContain("https://checkout.stripe.com/test");
    expect(buttonSend.mock.calls[0]?.[1]?.buttons).toEqual([
      { id: "cart_adjust", title: "Adjust" },
      { id: "cart_share_location", title: "Share Location" },
    ]);
  });

  it("reopens the Flow pre-filled when the customer taps Adjust", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      eventTime: "2:00 PM, 3 hours",
      startTime: "14:00",
      eventTypeId: "wedding",
      cupSize: "7oz",
      cups: 200,
      location: "Dewan Serbaguna, Shah Alam, Selangor",
      packageNotes: "Event: Wedding.",
      quoteSent: true,
    };
    const result = await handleCartClosingButton({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: db.thread.collected,
      buttonId: "cart_adjust",
      buttonTitle: "Adjust",
    });
    expect(result.handled).toBe(true);
    expect(flowSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        screen: "DETAILS",
        data: {
          customer_name: "Aina Rahman",
          venue_address: "Dewan Serbaguna, Shah Alam, Selangor",
        },
      }),
    );
    const firstCall = flowSend.mock.calls[0]?.[1] as { data?: Record<string, string> };
    expect(firstCall.data).not.toHaveProperty("start_time");
    expect(firstCall.data).not.toHaveProperty("cup_size");
    expect(firstCall.data).not.toHaveProperty("estimated_cups");
  });

  it("sends the native Send location pin picker when the customer taps Share Location", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      cupSize: "7oz",
      cups: 200,
      quoteSent: true,
      checkoutUrl: "https://checkout.stripe.com/test",
    };
    const result = await handleCartClosingButton({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: db.thread.collected,
      buttonId: "cart_share_location",
      buttonTitle: "Share Location",
    });
    expect(result.handled).toBe(true);
    expect(locationSend).toHaveBeenCalled();
    expect(db.thread.collected.awaitingVenue).toBe(true);
  });

  it("stores an inbound location pin without creating a second checkout when payment is already offered", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      eventTime: "2:00 PM, 3 hours",
      cupSize: "7oz",
      cups: 200,
      packageNotes: "none",
      awaitingVenue: true,
      checkoutUrl: "https://checkout.stripe.com/test",
      quoteSent: true,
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
    expect(checkout).not.toHaveBeenCalled();
    expect(buttonSend).not.toHaveBeenCalled();
    expect(result.reply).toBe("Venue saved.\nShah Alam Convention Centre, Seksyen 14, Shah Alam");
    expect(result.reply).not.toContain("Quotation");
    expect(result.reply).not.toContain("checkout.stripe.com");
  });

  it("confirms a venue pin after a failed quotation without resending the quote or the error", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      eventTime: "2:00 PM, 3 hours",
      cupSize: "7oz",
      cups: 200,
      packageNotes: "Event: Wedding.",
      awaitingVenue: true,
      quoteSent: true,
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
    expect(checkout).not.toHaveBeenCalled();
    expect(buttonSend).not.toHaveBeenCalled();
    expect(result.reply).toBe("Venue saved.\nShah Alam Convention Centre, Seksyen 14, Shah Alam");
    expect(result.reply).not.toMatch(/Quotation|Unauthorized|payment link/i);
  });

  it("saves a venue pin on a paid booking without asking them to pay again", async () => {
    vi.mocked(prisma.cartBooking.findFirst).mockResolvedValue({
      status: "paid",
      paymentType: "deposit",
    } as never);
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      eventTime: "2:00 PM, 3 hours",
      cupSize: "7oz",
      cups: 200,
      packageNotes: "none",
      checkoutUrl: "https://checkout.stripe.com/test",
      quoteSent: true,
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
    expect(checkout).not.toHaveBeenCalled();
    expect(result.reply).toBe("Venue saved.\nShah Alam Convention Centre, Seksyen 14, Shah Alam");
    expect(result.reply).not.toMatch(/Proceed Booking|have not paid|Quotation/i);
    expect(db.thread.status).toBe("booked");
    expect(prisma.cartBooking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: expect.arrayContaining(["paid", "PAID_IN_FULL"]) },
        }),
      }),
    );
  });

  it("keeps awaiting_full_payment when a venue pin arrives before full payment", async () => {
    vi.mocked(prisma.cartBooking.findFirst).mockResolvedValue({
      status: "awaiting_full_payment",
      paymentType: "full_payment",
    } as never);
    db.thread.collected = {
      customerName: "Aina Rahman",
      cupSize: "7oz",
      cups: 100,
      checkoutUrl: "https://checkout.stripe.com/test",
      quoteSent: true,
    };
    await handleCartBookingLocationPin({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: db.thread.collected,
      pin: { latitude: 3.07, longitude: 101.5, name: "Hall", address: "Shah Alam Selangor" },
    });
    expect(db.thread.status).toBe("awaiting_full_payment");
  });

  it("accepts a typed venue address after Share Location", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      eventTime: "2:00 PM, 3 hours",
      cupSize: "7oz",
      cups: 200,
      packageNotes: "none",
      awaitingVenue: true,
      checkoutUrl: "https://checkout.stripe.com/test",
      quoteSent: true,
    };
    const result = await handleCartTypedVenueIfAwaiting({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: db.thread.collected,
      text: "Dewan Serbaguna Shah Alam, Seksyen 14",
    });
    expect(result.handled).toBe(true);
    expect(result.reply).toBe("Venue saved.\nDewan Serbaguna Shah Alam, Seksyen 14");
    expect(result.reply).not.toContain("Quotation");
    expect(checkout).not.toHaveBeenCalled();
    expect(buttonSend).not.toHaveBeenCalled();
  });

  it("regenerates the quotation and a fresh Stripe link after a text cup-count edit", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      eventTime: "2:00 PM, 3 hours",
      cupSize: "7oz",
      cups: 200,
      packageNotes: "Event: Wedding.",
      quoteSent: true,
      checkoutUrl: "https://checkout.stripe.com/old",
    };
    const result = await handleCartQuoteFollowUpText({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: db.thread.collected,
      text: "change to 150 cups",
      now: new Date("2026-12-20T02:00:00.000Z"),
    });
    expect(result.handled).toBe(true);
    expect(checkout).toHaveBeenCalledWith(expect.objectContaining({ cups: 150, discountRm: 0 }));
    expect(ctaSend).toHaveBeenCalledTimes(1);
    expect(buttonSend).toHaveBeenCalledTimes(1);
    expect(String(ctaSend.mock.calls[0]?.[1]?.url ?? "")).toBe("https://checkout.stripe.com/test");
  });

  it("holds firm on a discount request and offers Adjust", async () => {
    db.thread.collected = {
      customerName: "Aina Rahman",
      eventDate: "2026-12-27",
      cupSize: "7oz",
      cups: 200,
      quoteSent: true,
    };
    const result = await handleCartQuoteFollowUpText({
      threadId: "thread-1",
      phone: "60123456789",
      fromNumber: "601154595369",
      previousCollected: db.thread.collected,
      text: "Can you give a discount?",
    });
    expect(result.handled).toBe(true);
    expect(checkout).not.toHaveBeenCalled();
    expect(buttonSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        body: expect.stringContaining("best event rate"),
      }),
    );
  });

  it("retries the published BOOKING screen when Meta rejects DETAILS with 131009", async () => {
    flowSend
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        error: "(#131009) Parameter value is not valid",
        errorCode: 131009,
      })
      .mockResolvedValueOnce({ ok: true, status: 200, messageId: "wamid.flow2" });
    const sent = await sendCartBookingFlowMessage({
      to: "60176683816",
      from: "601154595369",
    });
    expect(sent.ok).toBe(true);
    expect(flowSend).toHaveBeenNthCalledWith(
      1,
      "60176683816",
      expect.objectContaining({ screen: "DETAILS" }),
    );
    expect(flowSend).toHaveBeenNthCalledWith(
      2,
      "60176683816",
      expect.objectContaining({ screen: "BOOKING" }),
    );
    const retry = flowSend.mock.calls[1]?.[1] as { data?: unknown };
    expect(retry.data).toBeUndefined();
  });

  it("falls back when WHATSAPP_CART_BOOKING_FLOW_ID is unset", async () => {
    delete process.env.WHATSAPP_CART_BOOKING_FLOW_ID;
    const sent = await sendCartBookingFlowMessage({
      to: "60123456789",
      from: "601154595369",
    });
    expect(sent.ok).toBe(false);
    expect(sent.error).toMatch(/not configured/i);
    expect(flowSend).not.toHaveBeenCalled();
  });
});
