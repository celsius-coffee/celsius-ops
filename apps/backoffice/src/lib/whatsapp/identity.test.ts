import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildWhatsAppCloudFlowPayload,
  phoneTypedInMessage,
  whatsAppAddress,
  whatsAppContactLabel,
} from "@celsius/shared";
import { canonicalPhone } from "@/lib/cart-closing/window";

const prisma = vi.hoisted(() => ({
  whatsAppMessage: { findFirst: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
  cartBookingThread: { findUnique: vi.fn(), update: vi.fn() },
  cartBooking: { updateMany: vi.fn() },
  $transaction: vi.fn(async () => []),
}));
vi.mock("@/lib/prisma", () => ({ prisma }));

import { resolveWhatsAppSender } from "./identity";

const JEN = "MY.1000000000000001";
const LIEW = "MY.1000000000000002";

describe("WhatsApp customers without a phone number", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.whatsAppMessage.findFirst.mockResolvedValue(null);
    prisma.cartBookingThread.findUnique.mockResolvedValue(null);
  });

  it("keeps two such customers apart", async () => {
    const a = await resolveWhatsAppSender({ from_user_id: JEN });
    const b = await resolveWhatsAppSender({ from_user_id: LIEW });
    expect([a, b]).toEqual([JEN, LIEW]);
    expect(canonicalPhone(a!)).not.toBe(canonicalPhone(b!));
  });

  it("uses the phone we already saw with that user ID", async () => {
    prisma.whatsAppMessage.findFirst.mockResolvedValue({ fromNumber: "60123456789" });
    expect(await resolveWhatsAppSender({ from_user_id: JEN })).toBe("60123456789");
  });

  it("returns nobody rather than an empty sender", async () => {
    expect(await resolveWhatsAppSender({})).toBeNull();
    expect(await resolveWhatsAppSender({ from: "", from_user_id: "" })).toBeNull();
  });

  it("moves the chat to the phone once it shows, unless that phone has its own chat", async () => {
    prisma.cartBookingThread.findUnique.mockResolvedValueOnce({ id: "t1" }).mockResolvedValueOnce(null);
    expect(await resolveWhatsAppSender({ from: "60123456789", from_user_id: JEN })).toBe("60123456789");
    expect(prisma.cartBookingThread.update).toHaveBeenCalledWith({ where: { id: "t1" }, data: { phone: "60123456789" } });

    prisma.$transaction.mockClear();
    prisma.cartBookingThread.findUnique.mockResolvedValue({ id: "t2" });
    await resolveWhatsAppSender({ from: "60123456789", from_user_id: JEN });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("sends to a user ID in `recipient` and to a phone in `to`", () => {
    const base = { flowId: "f", body: "b", cta: "c" };
    const byId = buildWhatsAppCloudFlowPayload({ to: JEN, ...base });
    expect(byId.recipient).toBe(JEN);
    expect(byId).not.toHaveProperty("to");
    const byPhone = buildWhatsAppCloudFlowPayload({ to: "+60 12-345 6789", ...base });
    expect(byPhone.to).toBe("60123456789");
    expect(byPhone).not.toHaveProperty("recipient");
  });

  it("reads the typed phone for the team only", () => {
    const enquiry = "Hi Celsius Coffee\n\nName: Jen\nPhone: 012-345 6789\nEmail: a@b.co";
    expect(phoneTypedInMessage(enquiry)).toBe("60123456789");
    expect(phoneTypedInMessage("Phone: call me later")).toBeNull();
    expect(whatsAppContactLabel(JEN, "60123456789")).toBe("+60123456789 (typed by the customer)");
    expect(whatsAppContactLabel(JEN)).not.toContain(JEN);
    expect(whatsAppAddress(JEN)).toBe(JEN);
  });
});
