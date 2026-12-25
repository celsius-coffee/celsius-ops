import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DEFAULT_REPLY = {
  content: [
    {
      type: "text",
      text: "Thank you for asking, Aina. RM 1,390.00 is our best rate for your event on 16 Jan, and it includes the barista, cart and setup.\n\nTap Proceed to continue, or Adjust if you would like to change the cup count or cup size.",
    },
  ],
};
const model = vi.hoisted(() => ({ create: vi.fn() }));
const lessons = vi.hoisted(() => ({ findUnique: vi.fn(async (): Promise<unknown> => null) }));
const pulse = vi.hoisted(() => ({ sendPulse: vi.fn(async () => 1) }));
vi.mock("@celsius/agents/src/pulse", () => pulse);
vi.mock("./checkout", () => ({
  createCartCheckoutLink: vi.fn(async () => ({
    checkoutUrl: "https://checkout.stripe.com/new",
    bookingId: "booking-1",
    paymentMode: "deposit",
    amountDueNowRm: 100,
    remainingBalanceRm: 2180,
    totalRm: 2280,
    invoiceNumber: "CART-TEST",
  })),
  fetchCartInvoicePdf: vi.fn(async () => ({ bytes: new Uint8Array([1]), filename: "quote.pdf" })),
}));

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
      messages = { create: model.create };
    },
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    supplier: { findMany: vi.fn(async () => []) },
    appConfig: { findUnique: lessons.findUnique },
    cartBookingThread: {
      upsert: vi.fn(async () => db.thread),
      findUnique: vi.fn(async () => db.thread),
      update: vi.fn(async ({ data }: { data: { collected?: Record<string, unknown> } }) => {
        db.thread = { ...db.thread, collected: data.collected ?? db.thread.collected };
        return db.thread;
      }),
    },
    cartBooking: {
      findFirst: vi.fn(async (): Promise<Record<string, unknown> | null> => null),
      updateMany: vi.fn(async () => ({ count: 1 })),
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
    uploadWhatsAppCloudMedia: vi.fn(async () => ({ ok: true, status: 200, mediaId: "media-1" })),
    sendWhatsAppCloudText: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.txt" })),
    sendWhatsAppCloudFlow: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.flow" })),
    sendWhatsAppCloudReplyButtons: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.btn" })),
    sendWhatsAppCloudCtaUrl: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.cta" })),
    sendWhatsAppCloudLocationRequest: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.loc" })),
  };
});

import { sendWhatsAppCloudFlow, sendWhatsAppCloudCtaUrl, sendWhatsAppCloudReplyButtons, sendWhatsAppCloudText } from "@celsius/shared";
import { prisma } from "@/lib/prisma";
import { createCartCheckoutLink } from "./checkout";
import { cartFormDetailsFromChat, handleCartClosingInbound, handleCartUnreadableInbound } from "./agent";

const buttonSend = vi.mocked(sendWhatsAppCloudReplyButtons);
const textSend = vi.mocked(sendWhatsAppCloudText);
const flowSend = vi.mocked(sendWhatsAppCloudFlow);
const ctaSend = vi.mocked(sendWhatsAppCloudCtaUrl);

describe("cart closing agent inbound routing", () => {
  afterEach(() => vi.useRealTimers());
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-23T04:00:00.000Z") });
    model.create.mockReset();
    model.create.mockResolvedValue(DEFAULT_REPLY);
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
        eventTime: "10:00 AM",
        quoteSentAt: "2026-12-23T03:00:00.000Z",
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
    // One message: the answer with the Pay button, not the full terms again.
    expect(textSend).not.toHaveBeenCalled();
    expect(ctaSend).toHaveBeenCalledTimes(1);
    expect(ctaSend).toHaveBeenCalledWith(
      "60123456789",
      expect.objectContaining({
        displayText: "Pay deposit",
        url: "https://checkout.stripe.com/test",
        body: expect.not.stringContaining("Terms & Conditions"),
      }),
    );
  });

  const say = (text: string) =>
    handleCartClosingInbound({
      fromNumber: "60123456789",
      toNumber: "601154595369",
      text,
      waMessageId: `wamid.${text}`,
      type: "text",
    });
  const callTool = (name: string, input: Record<string, unknown> = {}) => ({
    content: [
      { type: "text", text: "Sure, one moment." },
      { type: "tool_use", id: "t1", name, input },
    ],
  });
  const answer = (text: string) => ({ content: [{ type: "text", text }] });

  it("answers before the quotation with the Get quotation button attached", async () => {
    db.thread.collected = { firstReplySent: true };
    model.create.mockResolvedValueOnce(answer("Yes, oat milk is available."));
    await say("ada oat milk?");
    expect(textSend).not.toHaveBeenCalled();
    expect(flowSend).toHaveBeenCalledTimes(1);
    expect(flowSend.mock.calls[0]?.[1]).toMatchObject({ body: "Yes, oat milk is available." });
  });

  it("fills the form with details typed in chat", async () => {
    db.thread.collected = { firstReplySent: true };
    model.create
      .mockResolvedValueOnce(
        callTool("save_form_details", {
          customerName: "Aina",
          eventDate: "2027-01-20",
          startTime: "14:00",
          venue: "Dewan Seri Melati, Shah Alam",
        }),
      )
      .mockResolvedValueOnce(answer("Your form is filled in. Tap Get quotation to pick the cups."));
    await say("Aina, wedding 20 Jan 2pm, 200 cups, Dewan Seri Melati Shah Alam");
    expect(flowSend).toHaveBeenCalledTimes(1);
    expect(flowSend.mock.calls[0]?.[1]?.data).toEqual({
      customer_name: "Aina",
      venue_address: "Dewan Seri Melati, Shah Alam",
    });
    expect(db.thread.collected.quoteSent).toBeUndefined();
  });

  it("does not send the form twice on the first message", async () => {
    db.thread.collected = {};
    model.create.mockResolvedValueOnce(answer("Yes, we cover Putrajaya."));
    await say("Can the cart come to Putrajaya for a company event?");
    expect(flowSend).toHaveBeenCalledTimes(1);
    expect(textSend).toHaveBeenCalledTimes(1);
  });

  it("ignores a past date typed in chat", () => {
    expect(cartFormDetailsFromChat({ eventDate: "2026-12-01" }, new Date("2026-12-23T04:00:00Z"))).toEqual({});
  });

  it("sends a changed quotation once, with nothing repeated after it", async () => {
    model.create.mockResolvedValueOnce(callTool("update_quote", { cups: 200 })).mockResolvedValueOnce(answer("DONE"));
    await say("make it 200 cups");
    expect(buttonSend).toHaveBeenCalledTimes(1);
    expect(textSend).not.toHaveBeenCalled();
  });

  it("answers a second question after the quotation without repeating the buttons", async () => {
    model.create
      .mockResolvedValueOnce(callTool("update_quote", { cups: 200 }))
      .mockResolvedValueOnce(answer("Yes, oat milk is available."));
    await say("200 cups, and ada oat milk?");
    expect(buttonSend).toHaveBeenCalledTimes(1);
    expect(textSend).toHaveBeenCalledTimes(1);
    expect(textSend.mock.calls[0]?.[1]).toBe("Yes, oat milk is available.");
  });

  it("sends a fresh payment link when the old one has expired", async () => {
    db.thread.collected = {
      ...db.thread.collected,
      termsSent: true,
      checkoutUrl: "https://checkout.stripe.com/old",
      checkoutCreatedAt: "2026-12-21T03:00:00.000Z",
      paymentMode: "deposit",
      amountDueNowRm: 100,
      remainingBalanceRm: 1290,
    };
    await say("ok nak bayar");
    expect(ctaSend).toHaveBeenCalledTimes(1);
    expect(ctaSend.mock.calls[0]?.[1]?.url).toBe("https://checkout.stripe.com/new");
  });

  it("tells a person once when the AI asks a teammate", async () => {
    model.create
      .mockResolvedValueOnce(callTool("ask_teammate", { question: "Can the cart go to Ipoh?" }))
      .mockResolvedValueOnce(answer("A teammate will reply to you here."));
    await say("boleh pergi ipoh?");
    expect(pulse.sendPulse).toHaveBeenCalledTimes(1);
    expect(db.thread.collected.needsHuman).toMatchObject({ reason: "Can the cart go to Ipoh?" });
    expect(textSend).toHaveBeenCalledTimes(1);
    model.create
      .mockResolvedValueOnce(callTool("ask_teammate", { question: "Still waiting on Ipoh." }))
      .mockResolvedValueOnce(answer("A teammate will reply to you here."));
    await say("so?");
    expect(pulse.sendPulse).toHaveBeenCalledTimes(1);
  });

  it("replies and tells a person when the model is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    model.create.mockRejectedValue(new Error("overloaded"));
    expect(await say("ada halal ke")).toBe(true);
    expect(textSend.mock.calls[0]?.[1]).toContain("teammate will reply");
    expect(pulse.sendPulse).toHaveBeenCalledTimes(1);
  });

  it("hands a voice note in an open cart chat to a person", async () => {
    const note = { fromNumber: "60123456789", toNumber: "601154595369", type: "audio", waMessageId: "wamid.vn" };
    expect(await handleCartUnreadableInbound(note)).toBe(true);
    expect(textSend).toHaveBeenCalledTimes(1);
    expect(pulse.sendPulse).toHaveBeenCalledTimes(1);
  });

  it("leaves files alone when the sender has no cart enquiry", async () => {
    db.thread.collected = {};
    const photo = { fromNumber: "60123456789", toNumber: "601154595369", type: "image", waMessageId: "wamid.img" };
    expect(await handleCartUnreadableInbound(photo)).toBe(false);
    expect(textSend).not.toHaveBeenCalled();
    expect(pulse.sendPulse).not.toHaveBeenCalled();
  });

  describe("drinks chosen in chat", () => {
    const updateMany = vi.mocked(prisma.cartBooking.updateMany);
    const checkout = vi.mocked(createCartCheckoutLink);
    const paidBooking = (extra: Record<string, unknown> = {}) =>
      vi.mocked(prisma.cartBooking.findFirst).mockResolvedValue({
        id: "b1",
        status: "paid",
        cups: 200,
        packageNotes: "Event: Nikah. Drinks: to be confirmed.",
        totalRm: 1680,
        amountPaidRm: 100,
        stripeBalanceCheckoutSessionId: null,
        ...extra,
      } as never);
    const pick = (input: Record<string, unknown>) =>
      model.create.mockResolvedValueOnce(callTool("save_menu", input)).mockResolvedValueOnce(answer("Noted, thank you."));
    afterEach(() => {
      vi.mocked(prisma.cartBooking.findFirst).mockResolvedValue(null as never);
    });

    it("saves drinks before payment without a new quotation", async () => {
      pick({ drinks: ["Latte", "Matcha", "Teh Tarik"] });
      await say("nak latte dengan matcha");
      expect(db.thread.collected.packageNotes).toBe("Drinks: Latte, Matcha.");
      expect(checkout).not.toHaveBeenCalled();
    });

    it("sends one fresh quotation when oat milk is added before payment", async () => {
      model.create.mockResolvedValueOnce(callTool("save_menu", { oatMilkCups: 30 })).mockResolvedValueOnce(answer("DONE"));
      await say("30 cawan oat milk");
      expect(checkout).toHaveBeenCalledTimes(1);
      expect((checkout.mock.calls[0] as unknown as [{ packageNotes: string; cups: number }])[0]).toMatchObject({
        packageNotes: "Oat milk: 30 cups.",
        cups: 100,
      });
      expect(buttonSend).toHaveBeenCalledTimes(1);
      expect(textSend).not.toHaveBeenCalled();
    });

    it("puts oat milk chosen after the deposit on the balance", async () => {
      paidBooking();
      pick({ drinks: ["Latte"], oatMilkCups: 50 });
      await say("latte, 50 oat milk");
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: "b1", status: "paid", stripeBalanceCheckoutSessionId: null, totalRm: 1680 },
        data: { packageNotes: "Event: Nikah. Drinks: Latte. Oat milk: 50 cups.", totalRm: 1730 },
      });
      const toolResult = JSON.stringify(model.create.mock.calls[1]?.[0].messages);
      expect(toolResult).toContain("remaining balance is RM 1630.00");
      expect(checkout).not.toHaveBeenCalled();
      expect(pulse.sendPulse).toHaveBeenCalledTimes(1);
    });

    it("never moves the total once the balance link exists, and asks a person", async () => {
      paidBooking({ status: "awaiting_balance", stripeBalanceCheckoutSessionId: "cs_1" });
      pick({ oatMilkCups: 50 });
      await say("tambah 50 oat milk");
      expect(updateMany).not.toHaveBeenCalled();
      expect(db.thread.collected.needsHuman).toMatchObject({ reason: expect.stringContaining("RM 50.00") });
    });

    it("still saves drinks alone after the balance link exists", async () => {
      paidBooking({ status: "awaiting_balance", stripeBalanceCheckoutSessionId: "cs_1" });
      pick({ drinks: ["Chocolate"] });
      await say("chocolate je");
      expect(updateMany).toHaveBeenCalledWith({
        where: { id: "b1", status: "awaiting_balance" },
        data: { packageNotes: "Event: Nikah. Drinks: Chocolate." },
      });
    });
  });

  it("reads what earlier chats taught, under its own rules, and still answers when that cannot be read", async () => {
    const lesson = { id: "l1", when: "The customer says it is expensive", tip: "Name what is included, then ask which part matters most", why: "", chats: [], createdAt: "2026-12-23T00:00:00Z" };
    lessons.findUnique.mockResolvedValueOnce({ value: { lessons: [{ ...lesson, status: "active" }, { ...lesson, id: "l2", tip: "Offer them a discount to close it", status: "active" }, { ...lesson, id: "l3", tip: "Seen only once, so not used", status: "watching" }], seen: {} } });
    await handleCartClosingInbound({ fromNumber: "60123456789", toNumber: "60115459", text: "mahal la", waMessageId: "wamid.lesson1", type: "text" });
    const system = model.create.mock.calls.at(-1)![0].system as string;
    expect(system.indexOf("Locked rules:")).toBeLessThan(system.indexOf("Name what is included"));
    expect(system).not.toContain("Offer them a discount");
    expect(system).not.toContain("Seen only once");

    lessons.findUnique.mockRejectedValueOnce(new Error("db down"));
    model.create.mockClear();
    await handleCartClosingInbound({ fromNumber: "60123456789", toNumber: "60115459", text: "mahal la", waMessageId: "wamid.lesson2", type: "text" });
    expect(model.create).toHaveBeenCalled();
  });
});
