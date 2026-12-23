import { beforeEach, describe, expect, it, vi } from "vitest";

const db = {
  thread: {
    id: "thread-1",
    phone: "60123456789",
    collected: {} as Record<string, unknown>,
    customerName: "Aina" as string | null,
    status: "quoted",
    aiPaused: false,
  },
};

vi.mock("@anthropic-ai/sdk", () => {
  return {
    default: class {
      messages = {
        create: vi.fn(async () => ({
          content: [
            {
              type: "text",
              text: "Thank you for asking, Aina. RM 1,390.00 is our best rate for your event on 16 Jan, and it includes the barista, cart and setup.\n\nTap Proceed to continue, or Adjust if you would like to change the cup count or cup size.",
            },
          ],
        })),
      };
    },
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    supplier: { findMany: vi.fn(async () => []) },
    cartBookingThread: {
      upsert: vi.fn(async () => db.thread),
      findUnique: vi.fn(async () => db.thread),
      update: vi.fn(async ({ data }: { data: { collected?: Record<string, unknown> } }) => {
        db.thread = { ...db.thread, collected: data.collected ?? db.thread.collected };
        return db.thread;
      }),
    },
    cartBooking: {
      findFirst: vi.fn(async () => null),
    },
    whatsAppMessage: {
      findMany: vi.fn(async () => []),
      findFirst: vi.fn(async () => ({ timestamp: new Date() })),
    },
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        cartBookingThread: {
          findUnique: vi.fn(async () => db.thread),
          update: vi.fn(async ({ data }: { data: { collected?: Record<string, unknown> } }) => {
            db.thread = { ...db.thread, collected: data.collected ?? db.thread.collected };
            return db.thread;
          }),
        },
      }),
    ),
  },
}));

vi.mock("@/lib/whatsapp-store", () => ({
  recordOutboundMessage: vi.fn(async () => "out-1"),
}));

vi.mock("@celsius/shared", async () => {
  const actual = await vi.importActual<typeof import("@celsius/shared")>("@celsius/shared");
  return {
    ...actual,
    sendWhatsAppCloudText: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.txt" })),
    sendWhatsAppCloudFlow: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.flow" })),
    sendWhatsAppCloudReplyButtons: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.btn" })),
    sendWhatsAppCloudCtaUrl: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.cta" })),
    sendWhatsAppCloudLocationRequest: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.loc" })),
  };
});

import { sendWhatsAppCloudCtaUrl, sendWhatsAppCloudReplyButtons, sendWhatsAppCloudText } from "@celsius/shared";
import { handleCartClosingInbound } from "./agent";

const buttonSend = vi.mocked(sendWhatsAppCloudReplyButtons);
const textSend = vi.mocked(sendWhatsAppCloudText);
const ctaSend = vi.mocked(sendWhatsAppCloudCtaUrl);

describe("cart closing agent inbound routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ANTHROPIC_API_KEY = "test-key";
    process.env.WHATSAPP_CART_BOOKING_FLOW_ID = "flow-123";
    db.thread = {
      id: "thread-1",
      phone: "60123456789",
      collected: {
        firstReplySent: true,
        quoteSent: true,
        customerName: "Aina",
        eventDate: "2027-01-16",
        cupSize: "13oz",
        cups: 100,
        location: "Dewan Seri Melati, Shah Alam",
        awaitingVenue: true,
      },
      customerName: "Aina",
      status: "quoted",
      aiPaused: false,
    };
  });

  it("sends a typed discount question to the agent and never saves it as the venue", async () => {
    const handled = await handleCartClosingInbound({
      fromNumber: "60123456789",
      toNumber: "601154595369",
      text: "Boleh murah lagi ke",
      waMessageId: "wamid.q1",
      type: "text",
    });
    expect(handled).toBe(true);
    expect(db.thread.collected.location).toBe("Dewan Seri Melati, Shah Alam");
    expect(buttonSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        buttons: [
          { id: "cart_adjust", title: "Adjust" },
          { id: "cart_proceed", title: "Proceed" },
        ],
        body: expect.stringContaining("Thank you for asking, Aina."),
      }),
    );
    expect(textSend).not.toHaveBeenCalled();
  });

  it("answers a typed question at the T&C step and brings the customer back to Pay deposit", async () => {
    db.thread.collected = {
      ...db.thread.collected,
      termsSent: true,
      checkoutUrl: "https://checkout.stripe.com/test",
      paymentMode: "deposit",
      amountDueNowRm: 100,
      remainingBalanceRm: 1290,
    };
    db.thread.status = "awaiting_deposit";
    const handled = await handleCartClosingInbound({
      fromNumber: "60123456789",
      toNumber: "601154595369",
      text: "Deposit tu refundable ke?",
      waMessageId: "wamid.q2",
      type: "text",
    });
    expect(handled).toBe(true);
    expect(textSend).toHaveBeenCalled();
    expect(ctaSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        displayText: "Pay deposit",
        url: "https://checkout.stripe.com/test",
        body: expect.stringContaining("Terms & Conditions"),
      }),
    );
  });
});
