import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { askProposals, decideBuyerCard } from "./ask-supplier";
import { namesOutlet } from "./group-chat";
import { chatsProposal, checkReading, messageIssues, replyProposal, verifyReply, type ChatLine, type ReaderAnswer, type SupplierThread } from "./read-chats";

const now = new Date("2027-01-01T12:00:00Z");
const m = (id: string, ours: boolean, text: string, at = "2027-01-01T10:58:04Z", sender = ours ? "Ariff" : "Ju Kek"): ChatLine => ({ id, ours, text, at, sender, kind: "text" });
const chat = [m("a", true, "SA\nChoc bar 20\nBrownies 1", "2026-12-31T03:00:00Z"), m("b", false, "Noted, delivery Saturday", "2026-12-31T03:10:00Z"), m("c", false, "Assalamualaikum. Is there any orders for tomorrow's delivery?")];
const thread: SupplierThread = {
  supplierId: "s1", supplier: "Kedai", group: "Celsius Coffee x Kedai’s", chat, profile: null,
  orders: [{ orderNumber: "CC-CC002-0490", outlet: "Celsius Coffee Shah Alam", status: "APPROVED", approved: true, sentToSupplier: true, deliveryDate: "2026-12-31", items: [] }],
};
const reply = "Waalaikumussalam Ju,\n\nThank you for checking. Our team is confirming tomorrow's order and will update you here shortly.\n\nThank you.\nTito\nCelsius Coffee Procurement";
const answer = (a: Partial<ReaderAnswer> = {}): ReaderAnswer => ({
  summary: "They ask about tomorrow.", waitingOn: "us", contact: "Ju", question: { message: 3, text: "Any order for tomorrow?" },
  orders: [{ orderNumber: "CC-CC002-0490", state: "confirmed", message: 2, newDate: "2027-01-02" }], outside: [{ outlet: "Shah Alam", items: "Choc bar, brownies", message: 1 }], reply, ...a,
});
const read = (a?: Partial<ReaderAnswer>) => checkReading(thread, chat, answer(a), null);

describe("B8 keeps only what a real message shows", () => {
  it("ties each claim to its message", () => {
    const r = read();
    expect(r).toMatchObject({ lastId: "c", waitingOn: "us", contact: "Ju", question: { messageId: "c" }, orders: [{ messageId: "b", newDate: "2027-01-02" }], outside: [{ messageId: "a" }] });
  });
  it("drops a missing message, an unknown order, and a confirmation we wrote ourselves", () => {
    const o = { orderNumber: "CC-CC002-0490", state: "confirmed", message: 1, newDate: "" };
    for (const bad of [o, { ...o, message: 99 }, { ...o, message: 2, orderNumber: "CC-X-1" }, { ...o, message: 2, state: "paid" }]) expect(read({ orders: [bad] }).orders).toEqual([]);
    expect(read({ question: { message: 1, text: "x" } })).toMatchObject({ waitingOn: "nobody", question: null });
    expect(read({ contact: "Ahmad" }).contact).toBeNull();
    expect(read({ outside: [{ outlet: "SA", items: "x", message: 2 }] }).outside).toEqual([]);
  });
});

describe("a reply to a supplier", () => {
  const nos = { orderNumbers: ["CC-CC002-0490"] };
  it("passes when it is professional and promises nothing", () => {
    expect(messageIssues(reply, nos)).toEqual([]);
    expect(messageIssues("Hi Aina,\n\nThank you for the reminder. I am checking these invoices with our finance team and will update you here.\n\nThank you.\nTito\nCelsius Coffee Procurement", nos)).toEqual([]);
    expect(messageIssues("Hi Ben,\n\nOrder CC-CC002-0490 is being prepared.", nos)).toEqual([]);
  });
  // the samples the owner judged the tone by (2 Jan 2027)
  it.each([
    "Waalaikumussalam Ju,\n\nThanks for checking. I'm confirming tomorrow's order now and will update you here soon.\n\nThanks,\nTito, Celsius Coffee",
    "Hi Aina,\n\nThanks for the reminder on INV-0001 and INV-0002. I'm checking them with our finance team and will get back to you here.\n\nThanks,\nTito, Celsius Coffee",
    "Hi Mei,\n\nThanks for letting me know about the butterhead. I'll check the replacement with our outlets and confirm here soon.\n\nThanks,\nTito, Celsius Coffee",
    "Hi, selamat pagi.\n\nTerima kasih sebab tanya. Saya tengah semak order untuk hari ini, nanti saya update di sini.\n\nTerima kasih,\nTito, Celsius Coffee",
  ])("sample passes %#", (t) => expect(messageIssues(t, nos)).toEqual([]));
  it.each(["Ok bang, noted", "Thank you boss", "Tq, will check", "Thank you 🙏", "Please send 3 cartons", "Please send 20kg", "We will pay tomorrow", "Kami sudah bayar", "It is RM 120", "See https://x.co", "Call 012-345 6789",
    "We agree to the substitute", "I confirm the substitute", "I will pay tomorrow", "I called you earlier", "I am a real person", "Please proceed", "About CC-CC001-9999", ""])("holds %j", (t) => expect(messageIssues(t, nos).length).toBeGreaterThan(0));
  it("is a card only when the supplier waits on us, and held when it oversteps", () => {
    const p = replyProposal(read(), nos.orderNumbers, chat, now)!;
    expect(verifyReply(p)).toEqual([]);
    expect(p.key).toBe("buyer:reply:s1:c");
    expect(replyProposal(read({ waitingOn: "nobody" }), [], chat, now)).toBeNull();
    expect(verifyReply(replyProposal(read({ reply: "Ok bang" }), [], chat, now)!)).not.toEqual([]);
  });
  const db = (newer: number) => {
    const upsert = vi.fn();
    return { upsert, db: { $queryRaw: vi.fn().mockResolvedValue([{ on: true, orders: null }]), $executeRaw: vi.fn().mockResolvedValue(1), supplierOutbox: { upsert }, supplierGroupMessage: { count: vi.fn().mockResolvedValue(newer) } } as unknown as PrismaClient };
  };
  it("is queued word for word, but not once someone wrote again", async () => {
    const p = replyProposal(read(), [], chat, now)!;
    const ok = db(0), late = db(1);
    expect((await decideBuyerCard(ok.db, p, "send", { id: "u1", name: "Ammar" })).recorded).toBe(true);
    expect(ok.upsert.mock.calls[0][0].create.body).toBe(reply);
    expect((await decideBuyerCard(late.db, p, "send", { id: "u1", name: "Ammar" })).error).toContain("Someone wrote");
    expect(late.upsert).not.toHaveBeenCalled();
  });
});

describe("what the reading changes elsewhere", () => {
  const order = { id: "o", orderNumber: "CC-CC002-0490", outlet: "Celsius Coffee Shah Alam", supplier: "Kedai", total: 1, status: "AWAITING_DELIVERY", deliveryDate: "2026-12-30", received: false, supplierId: "s1", createdAt: "2026-12-28T00:00:00Z", sent: true, billed: null, asked: false, group: "g", chat: [] };
  it("does not ask about an order the supplier moved to a later day", () => {
    expect(askProposals([order], "2027-01-01")).toHaveLength(1);
    expect(askProposals([{ ...order, reading: read().orders[0] }], "2027-01-01")).toEqual([]);
  });
  it("lists orders typed in the group that Office does not have", () => {
    expect(chatsProposal([read()], now)?.facts[0]).toContain("no purchase order in Office: Shah Alam");
    expect(chatsProposal([read({ outside: [] })], now)).toBeNull();
    expect(chatsProposal([read({ outside: [], reply: "" })], now)?.facts[0]).toContain("needs an answer from a person");
  });
  it("knows what the groups call our outlets", () => {
    for (const [t, o] of [["Conezion 3 ctn", "Putrajaya"], ["cyber: 2", "Tamarind"], ["SA\n1,1,20", "Shah Alam"]]) expect(namesOutlet(t, `Celsius Coffee ${o}`)).toBe(true);
    expect(namesOutlet("saya nak order", "Celsius Coffee Shah Alam")).toBe(false);
  });
});
