import { beforeEach, describe, expect, it, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  whatsAppMessage: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  cartBookingThread: { findUnique: vi.fn(async () => ({ id: "t1" })) },
}));
const handoff = vi.hoisted(() => ({ handOffCartThread: vi.fn(async () => undefined) }));
vi.mock("@/lib/prisma", () => ({ prisma }));
vi.mock("./handoff", () => handoff);

import { flagUndeliveredCartReply, recordCartDeliveryFailure } from "./delivery";

describe("cart replies that do not reach the customer", () => {
  beforeEach(() => vi.clearAllMocks());

  it("marks the chat when the last reply was refused", async () => {
    prisma.whatsAppMessage.findFirst.mockResolvedValue({ status: "failed", raw: { error: "The parameter to is required." } });
    await flagUndeliveredCartReply("MY.1", new Date());
    expect(handoff.handOffCartThread).toHaveBeenCalledWith({
      threadId: "t1",
      reason: expect.stringContaining("The parameter to is required."),
    });
  });

  it("stays quiet when a fallback got through or nothing was sent", async () => {
    prisma.whatsAppMessage.findFirst.mockResolvedValueOnce({ status: "sent", raw: {} }).mockResolvedValueOnce(null);
    await flagUndeliveredCartReply("MY.1", new Date());
    await flagUndeliveredCartReply("MY.1", new Date());
    expect(handoff.handOffCartThread).not.toHaveBeenCalled();
  });

  it("marks the chat when WhatsApp reports a failure later, for cart messages only", async () => {
    const row = { id: "m1", direction: "outbound", toNumber: "MY.1", status: "sent" };
    prisma.whatsAppMessage.findUnique.mockResolvedValueOnce({ ...row, raw: { agent: "supplier-chat" } });
    await recordCartDeliveryFailure("wamid.1", "Undeliverable");
    expect(prisma.whatsAppMessage.update).not.toHaveBeenCalled();
    prisma.whatsAppMessage.findUnique.mockResolvedValueOnce({ ...row, raw: { agent: "cart-closing" } });
    await recordCartDeliveryFailure("wamid.2", "Undeliverable");
    expect(prisma.whatsAppMessage.update).toHaveBeenCalled();
    expect(handoff.handOffCartThread).toHaveBeenCalledTimes(1);
  });
});
