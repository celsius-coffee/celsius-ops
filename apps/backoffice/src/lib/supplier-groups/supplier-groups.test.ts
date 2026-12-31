import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
import { keyMatches } from "./bridge";
import { MAX_MESSAGES, parseSync } from "./sync";

describe("the machines' keys", () => {
  const key = "a".repeat(64), sha = createHash("sha256").update(key).digest("hex");
  it("takes only the key whose fingerprint Office holds", () => {
    expect(keyMatches(key, sha)).toBe(true);
    for (const [k, s] of [["b".repeat(64), sha], [key, undefined], [key, ""], ["", createHash("sha256").update("").digest("hex")]] as const) expect(keyMatches(k, s)).toBe(false);
  });
});

describe("what the reader posts", () => {
  const m = { id: "A1", group: "1@g.us", at: 1798700000, fromUs: 0, senderId: "9@lid", sender: "Mei", type: "text", body: "ok\u0000", fileName: null };
  it("keeps good messages and drops broken ones", () => {
    const r = parseSync({ groups: [{ jid: "1@g.us", name: "PTS x Celsius" }, { jid: "60123@s.whatsapp.net", name: "a person" }], messages: [m, { ...m, id: "" }, { ...m, at: "x" }, { ...m, body: "" }, null] })!;
    expect(r.groups).toHaveLength(1);
    expect(r.messages).toEqual([{ id: "A1", group: "1@g.us", at: new Date(1798700000 * 1000).toISOString(), fromUs: false, senderId: "9@lid", sender: "Mei", type: "text", body: "ok", fileName: null }]);
    expect(r.skipped).toBe(4);
  });
  it("refuses anything that is not a sync", () => {
    for (const x of [null, {}, { groups: [], messages: "x" }, { groups: [], messages: Array(MAX_MESSAGES + 1).fill(m) }]) expect(parseSync(x)).toBeNull();
  });
});
