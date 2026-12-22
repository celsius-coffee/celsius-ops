import { beforeEach, describe, expect, it, vi } from "vitest";

const db = {
  collected: {} as Record<string, unknown>,
};

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<boolean>) =>
      fn({
        cartBookingThread: {
          findUnique: vi.fn(async () => ({ collected: db.collected })),
          update: vi.fn(async ({ data }: { data: { collected: Record<string, unknown> } }) => {
            db.collected = data.collected;
            return { collected: db.collected };
          }),
        },
      }),
    ),
  },
}));

import { claimCartCollectedFlag, claimCartInboundMessage } from "./claim-flag";

describe("cart inbound dedupe", () => {
  beforeEach(() => {
    db.collected = {};
  });

  it("claims a waMessageId once so Meta retries cannot send the first reply twice", async () => {
    expect(await claimCartInboundMessage({ threadId: "thread-1", waMessageId: "wamid.1" })).toBe(true);
    expect(db.collected.lastHandledWaMessageId).toBe("wamid.1");
    expect(await claimCartInboundMessage({ threadId: "thread-1", waMessageId: "wamid.1" })).toBe(false);
    expect(await claimCartInboundMessage({ threadId: "thread-1", waMessageId: "wamid.2" })).toBe(true);
  });

  it("claims firstReplySent once", async () => {
    expect(await claimCartCollectedFlag({ threadId: "thread-1", flag: "firstReplySent" })).toBe(true);
    expect(db.collected.firstReplySent).toBe(true);
    expect(await claimCartCollectedFlag({ threadId: "thread-1", flag: "firstReplySent" })).toBe(false);
  });
});
