import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { askProposals, decideBuyerCard, verifyAsk } from "./ask-supplier";
import { postedIn, supplierWord, type GroupMessage } from "./group-chat";
import { chaseAdvice, type OpenOrder } from "./watch";

const today = "2026-12-31";
const order = (o: Partial<OpenOrder> = {}): OpenOrder => ({
  id: "o1", orderNumber: "CC-CC001-0510", outlet: "Celsius Coffee Putrajaya", supplier: "PTS", total: 539.2, status: "AWAITING_DELIVERY",
  deliveryDate: "2026-12-29", received: false, supplierId: "s1", createdAt: "2026-12-27T02:00:00Z", sent: true, billed: null, asked: false, group: "PTS x Celsius Coffee", chat: [], ...o,
});
const msg = (m: Partial<GroupMessage>): GroupMessage => ({ at: "2026-12-28T02:00:00Z", ours: true, sender: "Tito", text: "", ...m });
const list = "Celsius Putrajaya\nChicken 2 ctn\nFries 3 ctn";

describe("orders in the supplier's group", () => {
  it("finds an order by its number, however it is typed, or by our list for the outlet", () => {
    expect(postedIn({ ...order(), createdAt: "2026-12-27T02:00:00Z" }, [msg({ ours: false, text: "ok cc cc001 0510 tomorrow" })])).toBeTruthy();
    expect(postedIn({ ...order(), createdAt: "2026-12-27T02:00:00Z" }, [msg({ text: list })])).toBeTruthy();
  });
  it("does not take another outlet's list, a supplier's list, or one from before the order", () => {
    for (const m of [msg({ text: list.replace("Putrajaya", "Tamarind") }), msg({ ours: false, text: list }), msg({ at: "2026-12-20T02:00:00Z", text: list })])
      expect(postedIn({ ...order(), createdAt: "2026-12-27T02:00:00Z" }, [m])).toBeNull();
  });
  it("reads only the supplier's words from the delivery day on", () => {
    const o = { ...order(), createdAt: "2026-12-27T02:00:00Z" };
    expect(supplierWord(o, [msg({ ours: false, at: "2026-12-30T02:00:00Z", text: "Putrajaya coming tomorrow" })])?.text).toContain("tomorrow");
    expect(supplierWord(o, [msg({ ours: true, at: "2026-12-30T02:00:00Z", text: "Putrajaya?" }), msg({ ours: false, text: "Putrajaya noted" })])).toBeNull();
  });
});

describe("B1 advice", () => {
  it("uses the bill, then the group, then says it was never sent", () => {
    expect(chaseAdvice(order({ billed: "INV0906389" }))).toContain("Bill INV0906389 is in");
    expect(chaseAdvice(order({ chat: [msg({ ours: false, at: "2026-12-30T02:00:00Z", text: "Putrajaya coming\ntomorrow" })] }))).toContain('on Wed 30 Dec: "Putrajaya coming tomorrow"');
    expect(chaseAdvice(order({ sent: false }))).toContain("never marked as sent");
    expect(chaseAdvice(order({ sent: false, chat: [msg({ text: list })] }))).toContain("if not, ask PTS");
  });
});

describe("B6 ask the supplier", () => {
  it("writes one message per supplier, naming every order", () => {
    const ps = askProposals([order(), order({ id: "o2", orderNumber: "CC-CC002-0480", outlet: "Celsius Coffee Shah Alam" })], today);
    expect(ps).toHaveLength(1);
    expect(verifyAsk(ps[0])).toEqual([]);
    expect(ps[0].facts[0]).toContain("CC-CC002-0480, Celsius Coffee Shah Alam, due Tue 29 Dec");
  });
  it("stays quiet when there is nothing to ask", () => {
    for (const o of [{ billed: "INV1" }, { asked: true }, { group: null }, { sent: false }, { received: true }, { deliveryDate: today },
      { chat: [msg({ ours: false, at: "2026-12-30T02:00:00Z", text: "Putrajaya tomorrow" })] }]) expect(askProposals([order(o)], today)).toEqual([]);
  });
  const db = (on: boolean) => {
    const upsert = vi.fn();
    return { upsert, db: { $queryRaw: vi.fn().mockResolvedValue([{ on }]), $executeRaw: vi.fn().mockResolvedValue(1), supplierOutbox: { upsert } } as unknown as PrismaClient };
  };
  const by = { id: "u1", name: "Ammar" };
  it("queues nothing while sending is off, or when the person says no", async () => {
    const [p] = askProposals([order()], today);
    const off = db(false);
    expect((await decideBuyerCard(off.db, p, "send", by)).error).toContain("not switched on");
    const no = db(true);
    expect((await decideBuyerCard(no.db, p, "skip", by)).recorded).toBe(true);
    expect(off.upsert).not.toHaveBeenCalled(); expect(no.upsert).not.toHaveBeenCalled();
  });
  it("queues exactly the words on the card, once per card", async () => {
    const [p] = askProposals([order()], today);
    const on = db(true);
    expect((await decideBuyerCard(on.db, p, "send", by)).recorded).toBe(true);
    expect(on.upsert.mock.calls[0][0]).toMatchObject({ where: { proposalKey: p.key }, update: {}, create: { body: p.facts[0], approvedById: "u1", orderIds: ["o1"] } });
  });
});
