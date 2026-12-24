import { describe, it, expect } from "vitest";
import { findRepeatDebits, payeeTokens, samePayee, type DebitLine } from "./repeat-debits";

const d = (s: string) => new Date(`${s}T10:00:00+08:00`);
const line = (p: Partial<DebitLine> & { id: string; txnDate: Date; amount: number; description: string }): DebitLine => ({
  reference: null, account: "2644", apInvoiceId: null, ...p,
});

describe("repeat-debits", () => {
  it("reduces a Maybank narration to payee words", () => {
    expect(payeeTokens("IBG TRANSFER ARYZTA MALAYSIA SDN BHD INV0894519")).toEqual(["aryzta"]);
    expect(samePayee(payeeTokens("DUITNOW KL FRIED CHICKEN"), payeeTokens("IBG KL FRIED CHICKEN 00653452"))).toBe(true);
    expect(samePayee(payeeTokens("DUITNOW BLANCOZ"), payeeTokens("DUITNOW JIJU CAKES"))).toBe(false);
  });

  it("flags the same bill sent twice on the same day (Aryzta, 22 Dec)", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-12-22"), amount: 426, description: "IBG ARYZTA MALAYSIA INV0894519", apInvoiceId: "inv1" }),
      line({ id: "b", txnDate: d("2026-12-22"), amount: 426, description: "IBG ARYZTA MALAYSIA INV0894519" }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].severity).toBe("high");
    expect(out[0].reason).toContain("same day");
  });

  it("flags a later repeat and a repeat from a second account", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-03-18"), amount: 1188, description: "FEAST MARKET IV-01329", account: "9345", apInvoiceId: "inv1" }),
      line({ id: "b", txnDate: d("2026-04-16"), amount: 1188, description: "FEAST MARKET", account: "9345" }),
      line({ id: "c", txnDate: d("2026-03-13"), amount: 305.3, description: "YOW SENG SDN BHD", account: "2644" }),
      line({ id: "e", txnDate: d("2026-03-15"), amount: 305.3, description: "YOW SENG SDN BHD YSIV2602-0894", account: "4384" }),
    ]);
    expect(out).toHaveLength(2);
    const yow = out.find((r) => r.amount === 305.3)!;
    expect(yow.reason).toContain("from two accounts");
    expect(yow.severity).toBe("review");
  });

  it("stays silent on a standing order: same amount, each linked to its own invoice", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-11-03"), amount: 924, description: "NYC TREATS", apInvoiceId: "w1" }),
      line({ id: "b", txnDate: d("2026-11-10"), amount: 924, description: "NYC TREATS", apInvoiceId: "w2" }),
    ]);
    expect(out).toHaveLength(0);
  });

  it("ignores different payees, small amounts, the same line imported twice, and gaps beyond the window", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-10-09"), amount: 455, description: "JIJU CAKES" }),
      line({ id: "b", txnDate: d("2026-10-09"), amount: 455, description: "BLANCOZ TRADING" }),
      line({ id: "c", txnDate: d("2026-10-09"), amount: 8.9, description: "LOTUS S" }),
      line({ id: "e", txnDate: d("2026-10-09"), amount: 8.9, description: "LOTUS S" }),
      line({ id: "f", txnDate: d("2026-06-08"), amount: 316.9, description: "BGS TRADING", reference: "r4781" }),
      line({ id: "g", txnDate: d("2026-06-08"), amount: 316.9, description: "BGS TRADING", reference: "r4781" }),
      line({ id: "h", txnDate: d("2026-01-02"), amount: 700, description: "ELITE PAC" }),
      line({ id: "i", txnDate: d("2026-03-30"), amount: 700, description: "ELITE PAC" }),
    ]);
    expect(out).toHaveLength(0);
  });

  it("pairs three identical transfers once each, not three times", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-05-16"), amount: 2533.5, description: "COLLECTIVE PROJECT IV-01987", apInvoiceId: "inv1" }),
      line({ id: "b", txnDate: d("2026-05-20"), amount: 2533.5, description: "COLLECTIVE PROJECT" }),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].daysApart).toBe(4);
  });
});
