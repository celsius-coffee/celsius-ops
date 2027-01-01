import { beforeEach, describe, expect, it, vi } from "vitest";

type ThreadRow = {
  id: string;
  phone: string;
  customerName: string | null;
  aiPaused: boolean;
  lastInboundAt: Date | null;
  collected: Record<string, unknown>;
  status: string;
};

const OWNER_PHONE = "60109335369";
const CUSTOMER_PHONE = "60123456789";
const BUSINESS = "601154595369";

const db = {
  users: [
    { id: "owner-1", name: "Ammar", phone: OWNER_PHONE, role: "OWNER", status: "ACTIVE" },
  ],
  thread: null as ThreadRow | null,
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    user: {
      findMany: vi.fn(async () => db.users),
    },
    cartBookingThread: {
      findUnique: vi.fn(async ({ where }: { where: { phone: string } }) => {
        if (!db.thread || db.thread.phone !== where.phone) return null;
        return db.thread;
      }),
      upsert: vi.fn(async ({ where, create, update }: { where: { phone: string }; create: ThreadRow; update: Partial<ThreadRow> }) => {
        if (db.thread && db.thread.phone === where.phone) {
          db.thread = { ...db.thread, ...update, collected: (update.collected as Record<string, unknown>) ?? db.thread.collected };
          return db.thread;
        }
        db.thread = {
          id: "thread-1",
          phone: create.phone,
          customerName: create.customerName ?? null,
          aiPaused: create.aiPaused ?? false,
          lastInboundAt: create.lastInboundAt ?? null,
          collected: (create.collected as Record<string, unknown>) ?? {},
          status: create.status ?? "open",
        };
        return db.thread;
      }),
      update: vi.fn(async ({ where, data }: { where: { phone?: string; id?: string }; data: Partial<ThreadRow> }) => {
        if (!db.thread) throw new Error("missing thread");
        if (where.phone && db.thread.phone !== where.phone) throw new Error("phone mismatch");
        if (where.id && db.thread.id !== where.id) throw new Error("id mismatch");
        db.thread = {
          ...db.thread,
          ...data,
          collected: (data.collected as Record<string, unknown>) ?? db.thread.collected,
        };
        return db.thread;
      }),
    },
    cartBooking: {
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
  },
}));

vi.mock("@/lib/ops-pulse/inbound", async () => {
  const actual = await vi.importActual<typeof import("@/lib/ops-pulse/inbound")>("@/lib/ops-pulse/inbound");
  return {
    ...actual,
    handleInboundAck: vi.fn(async () => null),
  };
});
vi.mock("@/lib/inventory/exec/outlet-delivery-check", () => ({
  handleOutletDeliveryReply: vi.fn(async () => null),
}));
vi.mock("@/lib/hr/agent/pending", () => ({ handleHrConfirmReply: vi.fn(async () => false) }));
vi.mock("@/lib/hr/pt-loop/inbound", () => ({ handleStaffLoopReply: vi.fn(async () => false) }));
vi.mock("@/lib/hr/agent/staff-assistant", () => ({
  handleStaffInbound: vi.fn(async () => ({ handled: false })),
}));
vi.mock("@/lib/inventory/agents/supplier-chat-agent", () => ({
  handleSupplierMessage: vi.fn(async () => ({})),
}));
vi.mock("@/lib/inventory/agents/invoice-capture", () => ({
  captureSupplierDocument: vi.fn(async () => undefined),
}));
vi.mock("@/lib/inventory/procurement-po-send", () => ({
  sendPendingPurchaseOrders: vi.fn(async () => undefined),
}));
vi.mock("@/lib/whatsapp-store", () => ({
  recordOutboundMessage: vi.fn(async () => "out-1"),
}));
vi.mock("@celsius/shared", async () => {
  const actual = await vi.importActual<typeof import("@celsius/shared")>("@celsius/shared");
  return {
    ...actual,
    sendWhatsAppCloudText: vi.fn(async () => ({ ok: true, status: 200, messageId: "wamid.out" })),
  };
});

vi.mock("@/lib/ops-intake", () => ({
  handleInternalInbound: vi.fn(async ({ fromNumber }: { fromNumber: string }) => {
    const digits = fromNumber.replace(/[^0-9]/g, "");
    const internal = digits.endsWith(OWNER_PHONE.slice(-9));
    return { internal, filed: false };
  }),
}));

vi.mock("@/lib/cart-closing/agent", () => ({
  handleCartClosingInbound: vi.fn(async () => true),
  handleCartUnreadableInbound: vi.fn(async () => true),
}));

import { sendWhatsAppCloudText } from "@celsius/shared";
import { handleInternalInbound } from "@/lib/ops-intake";
import { handleCartClosingInbound } from "@/lib/cart-closing/agent";
import { TEST_MODE_OFF_REPLY, TEST_MODE_ON_REPLY } from "@/lib/cart-closing/test-mode";
import { routeInboundWhatsAppMessage } from "./route-inbound";

const intake = vi.mocked(handleInternalInbound);
const closing = vi.mocked(handleCartClosingInbound);
const sendText = vi.mocked(sendWhatsAppCloudText);

let seq = 0;
async function inbound(from: string, text: string) {
  seq += 1;
  await routeInboundWhatsAppMessage({
    msg: { from, id: `wamid.${seq}`, type: "text", text: { body: text } },
    businessNumber: BUSINESS,
    mediaUrl: null,
    isNewInbound: true,
    body: text,
  });
}

describe("WhatsApp cart closing test mode routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.thread = null;
    seq = 0;
  });

  it("does not route a Meta retry of the same inbound to the closing agent", async () => {
    await routeInboundWhatsAppMessage({
      msg: { from: CUSTOMER_PHONE, id: "wamid.retry", type: "text", text: { body: "Hi" } },
      businessNumber: BUSINESS,
      mediaUrl: null,
      isNewInbound: false,
      body: "Hi",
    });
    expect(closing).not.toHaveBeenCalled();
  });

  it("lets an internal owner enter test mode with /test and then routes Hi and a booking ask to the closing agent", async () => {
    await inbound(OWNER_PHONE, "/test");

    expect(db.thread?.collected.testMode).toBe(true);
    expect(db.thread?.status).toBe("open");
    expect(db.thread?.customerName).toBe("TEST");
    expect(sendText).toHaveBeenCalledWith(OWNER_PHONE, TEST_MODE_ON_REPLY, expect.anything());
    expect(intake).not.toHaveBeenCalled();
    expect(closing).not.toHaveBeenCalled();

    await inbound(OWNER_PHONE, "Hi");
    await inbound(OWNER_PHONE, "Nak book coffee cart boleh ke");

    expect(closing).toHaveBeenCalledTimes(2);
    expect(closing).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ fromNumber: OWNER_PHONE, text: "Hi" }),
    );
    expect(closing).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ fromNumber: OWNER_PHONE, text: "Nak book coffee cart boleh ke" }),
    );
    expect(intake).not.toHaveBeenCalled();
  });

  it("resets an active test session when /test is sent again", async () => {
    await inbound(OWNER_PHONE, "/test");
    await inbound(OWNER_PHONE, "Hi");
    if (db.thread) {
      db.thread.collected = { ...db.thread.collected, location: "Shah Alam", cups: 100 };
      db.thread.status = "quoted";
    }
    await inbound(OWNER_PHONE, "/test-closing");

    expect(db.thread?.collected.testMode).toBe(true);
    expect(db.thread?.collected.location).toBeUndefined();
    expect(db.thread?.collected.cups).toBeUndefined();
    expect(db.thread?.status).toBe("open");
    expect(db.thread?.customerName).toBe("TEST");
    expect(sendText).toHaveBeenLastCalledWith(OWNER_PHONE, TEST_MODE_ON_REPLY, expect.anything());
    expect(intake).not.toHaveBeenCalled();
  });

  it("exits test mode on /ops and returns the owner phone to ops-intake", async () => {
    await inbound(OWNER_PHONE, "/test");
    await inbound(OWNER_PHONE, "Hi");
    expect(closing).toHaveBeenCalledTimes(1);

    await inbound(OWNER_PHONE, "/ops");

    expect(db.thread?.status).toBe("closed");
    expect(db.thread?.collected.testMode).toBe(false);
    expect(sendText).toHaveBeenLastCalledWith(OWNER_PHONE, TEST_MODE_OFF_REPLY, expect.anything());

    closing.mockClear();
    intake.mockClear();

    await inbound(OWNER_PHONE, "POS tak boleh print");

    expect(intake).toHaveBeenCalledTimes(1);
    expect(closing).not.toHaveBeenCalled();
  });

  it("keeps an internal owner on ops-intake until they send /test", async () => {
    await inbound(OWNER_PHONE, "Hi");

    expect(intake).toHaveBeenCalledTimes(1);
    expect(closing).not.toHaveBeenCalled();
    expect(db.thread).toBeNull();
  });

  it("routes real external customers to the closing agent and ignores /test as a toggle", async () => {
    await inbound(CUSTOMER_PHONE, "Hi");
    await inbound(CUSTOMER_PHONE, "Nak book coffee cart boleh ke");
    await inbound(CUSTOMER_PHONE, "/test");

    expect(closing).toHaveBeenCalledTimes(3);
    expect(intake).toHaveBeenCalledTimes(3);
    expect(closing).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ fromNumber: CUSTOMER_PHONE, text: "Hi" }),
    );
    expect(db.thread).toBeNull();
    expect(sendText).not.toHaveBeenCalled();
  });

  it("routes a customer Flow nfm_reply and a location pin to the closing agent", async () => {
    await routeInboundWhatsAppMessage({
      msg: {
        from: CUSTOMER_PHONE,
        id: "wamid.flow",
        type: "interactive",
        interactive: {
          type: "nfm_reply",
          nfm_reply: { name: "flow", body: "Sent", response_json: "{\"cups\":\"200\"}" },
        },
      },
      businessNumber: BUSINESS,
      mediaUrl: null,
      isNewInbound: true,
      body: "{\"cups\":\"200\"}",
    });
    await routeInboundWhatsAppMessage({
      msg: {
        from: CUSTOMER_PHONE,
        id: "wamid.pin",
        type: "location",
        location: { latitude: 3.07, longitude: 101.52, name: "SACC", address: "Shah Alam" },
      },
      businessNumber: BUSINESS,
      mediaUrl: null,
      isNewInbound: true,
      body: "SACC Shah Alam 3.07 101.52",
    });

    expect(closing).toHaveBeenCalledTimes(2);
    expect(closing).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        fromNumber: CUSTOMER_PHONE,
        type: "interactive",
        nfmReplyJson: "{\"cups\":\"200\"}",
      }),
    );
    expect(closing).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        fromNumber: CUSTOMER_PHONE,
        type: "location",
        location: expect.objectContaining({ latitude: 3.07, longitude: 101.52 }),
      }),
    );
  });

  it("routes Adjust and Share Location button taps to the closing agent", async () => {
    await routeInboundWhatsAppMessage({
      msg: {
        from: CUSTOMER_PHONE,
        id: "wamid.adjust",
        type: "interactive",
        interactive: {
          type: "button_reply",
          button_reply: { id: "cart_adjust", title: "Adjust" },
        },
      },
      businessNumber: BUSINESS,
      mediaUrl: null,
      isNewInbound: true,
      body: "Adjust",
    });

    expect(closing).toHaveBeenCalledWith(
      expect.objectContaining({
        fromNumber: CUSTOMER_PHONE,
        type: "interactive",
        buttonReplyId: "cart_adjust",
        buttonReplyTitle: "Adjust",
      }),
    );
  });

  it("sends a person with only a WhatsApp user ID straight to the closing agent", async () => {
    await inbound("MY.1000000000000001", "Hi");
    expect(closing).toHaveBeenCalledWith(expect.objectContaining({ fromNumber: "MY.1000000000000001" }));
    expect(intake).not.toHaveBeenCalled();
  });
});
