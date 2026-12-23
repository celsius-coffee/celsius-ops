import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    outlet: { findMany: vi.fn() },
    parLevel: { aggregate: vi.fn() },
    whatsAppMessage: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    order: { findMany: vi.fn() },
    supplier: { findMany: vi.fn() },
    invoice: { count: vi.fn() },
    pendingPop: { findMany: vi.fn() },
  },
}));

vi.mock("@/lib/ops-pulse/sender", () => ({
  sendList: vi.fn(),
}));

vi.mock("@/lib/ops-pulse/router", () => ({
  resolveOwner: vi.fn(),
}));

import { prisma } from "@/lib/prisma";
import { sendList } from "@/lib/ops-pulse/sender";
import { resolveOwner } from "@/lib/ops-pulse/router";
import { runLoopWatchdog } from "./loop-watchdog";

const mocked = {
  outletFindMany: vi.mocked(prisma.outlet.findMany),
  parAggregate: vi.mocked(prisma.parLevel.aggregate),
  waFindMany: vi.mocked(prisma.whatsAppMessage.findMany),
  invoiceCount: vi.mocked(prisma.invoice.count),
  pendingPopFindMany: vi.mocked(prisma.pendingPop.findMany),
  sendList: vi.mocked(sendList),
  resolveOwner: vi.mocked(resolveOwner),
};

function healthyDb() {
  mocked.outletFindMany.mockResolvedValue([]);
  mocked.parAggregate.mockResolvedValue({ _max: { lastCalculated: new Date() } } as never);
  mocked.waFindMany.mockResolvedValue([]);
  mocked.invoiceCount.mockResolvedValue(0);
  mocked.pendingPopFindMany.mockResolvedValue([]);
}

describe("runLoopWatchdog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    healthyDb();
    mocked.resolveOwner.mockResolvedValue({
      userId: "owner-1",
      name: "Ammar",
      phone: "+60123456789",
      role: "OWNER",
      fallback: false,
    });
    mocked.sendList.mockResolvedValue({ ok: true, messageId: "wamid.test" } as never);
  });

  it("returns no findings and never sends WhatsApp when the loop is healthy", async () => {
    const result = await runLoopWatchdog();
    expect(result).toEqual({ findings: [], alerted: false, skipped: "no-findings" });
    expect(mocked.sendList).not.toHaveBeenCalled();
    expect(mocked.resolveOwner).not.toHaveBeenCalled();
  });

  it("logs run-failure findings without sending an owner WhatsApp ops_list update", async () => {
    const result = await runLoopWatchdog({ runFailures: ["exec threw: boom"] });
    expect(result.findings).toEqual(["exec threw: boom"]);
    expect(result.alerted).toBe(false);
    expect(mocked.sendList).not.toHaveBeenCalled();
    expect(mocked.resolveOwner).not.toHaveBeenCalled();
  });

  it("still reports stale pars and keeps alerted=false", async () => {
    mocked.outletFindMany.mockResolvedValue([{ id: "o1", name: "Shah Alam" }] as never);
    mocked.parAggregate.mockResolvedValue({
      _max: { lastCalculated: new Date(Date.now() - 10 * 86_400_000) },
    } as never);

    const result = await runLoopWatchdog();
    expect(result.findings.some((f) => f.includes("Pars stale at Shah Alam"))).toBe(true);
    expect(result.alerted).toBe(false);
    expect(mocked.sendList).not.toHaveBeenCalled();
  });
});
