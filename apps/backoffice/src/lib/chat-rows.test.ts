import { describe, expect, it } from "vitest";
import { chatRows, type SupplierThread } from "./chat-rows";
import { chatOf } from "./inbox/chat-of";
import { formatChatTime } from "./inbox/format";
import { agentRooms, supplierHits } from "./palette";
import type { InboxItem } from "./inbox/types";

const now = Date.parse("2026-12-30T04:00:00Z");
const item = (id: string, source: string, at?: string) => ({ id, source, title: `Item ${id}`, at }) as unknown as InboxItem;
const thread = (key: string, o: Partial<SupplierThread> = {}): SupplierThread =>
  ({ key, name: key, preview: "Hi", lastAt: "2026-12-30T01:00:00Z", needsAttention: false, awaitingReply: false, registered: true, hasMessages: true, ...o });

describe("Chats", () => {
  it("an item sits with the agent that prepared it, else the one whose area it is", () => {
    expect(chatOf({ source: "leave", agent: undefined })).toBe("roster");
    expect(chatOf({ source: "leave", agent: "buyer" } as never)).toBe("buyer");
    expect(chatOf({ source: "never-seen", agent: undefined } as never)).toBe("agents-leader");
  });
  it("newest first, and an item due later never jumps the queue", () => {
    const rows = chatRows({ items: [item("a", "leave", "2026-12-30T02:00:00Z"), item("b", "claims", "2027-01-05T00:00:00Z")], threads: [thread("s1")], seen: {}, everyAgent: false, now });
    expect(rows.map((r) => r.id)).toEqual(["roster", "sup:s1", "payables"]);
    expect(rows[2].at).toBeNull();
  });
  it("opened items and supplier chats stop counting as new, but still need the person", () => {
    const seen = { roster: ["a"], "sup:s1": "2026-12-30T01:00:00Z" };
    const rows = chatRows({ items: [item("a", "leave", "2026-12-30T02:00:00Z")], threads: [thread("s1", { awaitingReply: true })], seen, everyAgent: false, now });
    expect(rows.map((r) => [r.unread, r.needs])).toEqual([[0, true], [0, true]]);
    const later = chatRows({ items: [], threads: [thread("s1", { awaitingReply: true, lastAt: "2026-12-30T03:00:00Z" })], seen, everyAgent: false, now });
    expect(later[0].unread).toBe(1);
  });
  it("leaves out numbers that are not a supplier's", () => {
    expect(chatRows({ items: [], threads: [thread("x", { registered: false }), thread("y", { hasMessages: false })], seen: {}, everyAgent: false, now })).toEqual([]);
  });
  it("times read like a messenger's, in Malaysia time", () => {
    const at = new Date(now); // 12 PM MYT, 30 Dec
    expect(formatChatTime("2026-12-29T16:30:00Z", at)).toBe("12:30 AM");
    expect(formatChatTime("2026-12-29T15:30:00Z", at)).toBe("Yesterday");
    expect(formatChatTime("2026-11-09T04:00:00Z", at)).toBe("9 Nov");
    expect(formatChatTime("nope", at)).toBe("");
  });
});

describe("⌘K", () => {
  it("finds agents at work and suppliers in use", () => {
    expect(agentRooms([{ key: "buyer", name: "Buyer", birth: {} }, { key: "tax", name: "Buyer two" }], " buy")).toEqual([{ label: "Buyer", href: "/chats/buyer", crumb: "Agent" }]);
    const list = [{ id: "1", name: "Test Dairy", status: "ACTIVE" }, { id: "2", name: "Dairy old", status: "INACTIVE" }];
    expect(supplierHits(list, "dairy").map((s) => s.href)).toEqual(["/inventory/suppliers?open=1"]);
    expect(supplierHits(list, "d")).toEqual([]);
  });
});
