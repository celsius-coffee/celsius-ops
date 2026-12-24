import { describe, it, expect } from "vitest";
import { findRepeatDebits, payeeTokens, samePayee, narrationRefs, type DebitLine } from "./repeat-debits";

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

  it("catches a same-day double whose second transfer is linked to a GRNI copy or a re-keyed number", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-07-14"), amount: 768, description: "KL FRIED CHICKEN", account: "4384", apInvoiceId: "i1", apInvoiceNumber: "00653452" }),
      line({ id: "b", txnDate: d("2026-07-14"), amount: 768, description: "KL FRIED CHICKEN", account: "4384", apInvoiceId: "i2", apInvoiceNumber: "GRNI-CC002-1234" }),
      line({ id: "c", txnDate: d("2026-09-03"), amount: 424.8, description: "MILK N MOKA", apInvoiceId: "i3", apInvoiceNumber: "IVCT-00013371" }),
      line({ id: "e", txnDate: d("2026-09-03"), amount: 424.8, description: "MILK N MOKA", apInvoiceId: "i4", apInvoiceNumber: "IVCT-00013371A" }),
    ]);
    expect(out).toHaveLength(2);
  });

  it("stays silent when each narration quotes a different invoice (weekly bills)", () => {
    expect(narrationRefs("TMM RESOURCES 1-13058")).toEqual(new Set(["113058"]));
    expect(narrationRefs("SAL 20260831")).toEqual(new Set());
    expect(narrationRefs("PT W35/26 FARAH")).toEqual(new Set());
    expect(narrationRefs("Week10/26")).toEqual(new Set());
    expect(narrationRefs("COLLECTIVE IV-02008")).toEqual(new Set(["02008"]));
    expect(narrationRefs("365EAT 365IN2605-0114")).not.toEqual(narrationRefs("365EAT 365IN2605-0115"));
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-10-01"), amount: 817.8, description: "TMM RESOURCES 1-13058" }),
      line({ id: "b", txnDate: d("2026-10-08"), amount: 817.8, description: "TMM RESOURCES 1-13091" }),
    ]);
    expect(out).toHaveLength(0);
  });

  it("doesn't treat two staff paid from the same outlet as one payee", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-09-01"), amount: 2025.63, description: "SAL AUG26 PUTRAJAYA AHMAD" }),
      line({ id: "b", txnDate: d("2026-09-01"), amount: 2025.63, description: "SAL AUG26 PUTRAJAYA SITI" }),
    ]);
    expect(out).toHaveLength(0);
  });

  it("skips standing orders paid on 3+ days, but still flags a same-day double among them", () => {
    const rent = (id: string, day: string) => line({ id, txnDate: d(day), amount: 10293.66, description: "TUJUAN GEMILANG RENT" });
    const out = findRepeatDebits([rent("a", "2026-01-05"), rent("b", "2026-02-05"), rent("c", "2026-03-05"), rent("e", "2026-03-05")]);
    expect(out).toHaveLength(1);
    expect(out[0].severity).toBe("high");
  });

  it("marks a repeat refunded when the same amount comes back from the payee", () => {
    const out = findRepeatDebits(
      [
        line({ id: "a", txnDate: d("2026-05-12"), amount: 806, description: "COUNTRY BREAD BAKER" }),
        line({ id: "b", txnDate: d("2026-05-12"), amount: 806, description: "COUNTRY BREAD BAKER" }),
        line({ id: "c", txnDate: d("2026-05-19"), amount: 806, description: "COUNTRY BREAD BAKER" }),
        line({ id: "e", txnDate: d("2026-05-19"), amount: 806, description: "COUNTRY BREAD BAKER" }),
      ],
      { credits: [
        { id: "qr", txnDate: d("2026-05-20"), amount: 806, description: "DUITNOW QR COUNTRY BREAD" },
        { id: "cr", txnDate: d("2026-06-08"), amount: 3224, description: "COUNTRY BREAD BAKER REFUND OVERPAYMENT" },
      ] },
    );
    // One lump refund covers both pairs.
    expect(out).toHaveLength(2);
    expect(out.every((r) => r.refunded?.date === "2026-06-08")).toBe(true);
  });

  it("ignores an account number that appears every month (utility bills)", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-03-05"), amount: 198, description: "TT DOTCOM 1036552214" }),
      line({ id: "b", txnDate: d("2026-04-05"), amount: 198, description: "TT DOTCOM 1036552214" }),
      line({ id: "c", txnDate: d("2026-05-05"), amount: 198, description: "TT DOTCOM 1036552214" }),
      line({ id: "e", txnDate: d("2026-05-05"), amount: 198, description: "TT DOTCOM 1036552214" }),
    ]);
    expect(out.map((r) => r.first.date)).toEqual(["2026-05-05"]);
  });

  it("treats two transfers quoting the same invoice as one bill, despite wrong links or a regular payee", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-07-14"), amount: 768, description: "KL FRIED CHICKEN 00653452", apInvoiceId: "i1", apInvoiceNumber: "00653452" }),
      line({ id: "b", txnDate: d("2026-07-14"), amount: 768, description: "KL FRIED CHICKEN 00653452", apInvoiceId: "i2", apInvoiceNumber: "00655541" }),
      line({ id: "c", txnDate: d("2026-02-18"), amount: 1188, description: "FEAST MARKET IV-01300" }),
      line({ id: "e", txnDate: d("2026-03-18"), amount: 1188, description: "FEAST MARKET IV-01329" }),
      line({ id: "f", txnDate: d("2026-04-16"), amount: 1188, description: "FEAST MARKET IV-01329" }),
    ]);
    expect(out.map((r) => r.amount).sort()).toEqual([1188, 768]);
  });

  it("skips two people who share a first name, and deposit + balance instalments", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-08-07"), amount: 250, description: "PART TIME NURUL AIN" }),
      line({ id: "b", txnDate: d("2026-08-07"), amount: 250, description: "PART TIME NURUL HUDA" }),
      line({ id: "c", txnDate: d("2026-03-02"), amount: 1572.75, description: "COLLECTIVE IV01811 1/2" }),
      line({ id: "e", txnDate: d("2026-03-20"), amount: 1572.75, description: "COLLECTIVE IV01811 2/2" }),
    ]);
    expect(out).toEqual([]);
  });

  it("skips namesakes with bin/binti, and the same part-timer paid for different weeks", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-09-01"), amount: 2083.33, description: "MUHAMMAD ADIB BIN AZMAN" }),
      line({ id: "b", txnDate: d("2026-09-01"), amount: 2083.33, description: "MUHAMMAD ZARIF BIN AZLAN" }),
      line({ id: "c", txnDate: d("2026-08-25"), amount: 240, description: "ABIE HAKIMI W35" }),
      line({ id: "e", txnDate: d("2026-10-13"), amount: 240, description: "ABIE HAKIMI W42" }),
    ]);
    expect(out).toEqual([]);
  });

  it("keeps an invoice number paid as deposit and balances within one month", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-05-01"), amount: 1000, description: "COLLECTIVE IV-01987 DEPOSIT" }),
      line({ id: "b", txnDate: d("2026-05-16"), amount: 2533.5, description: "COLLECTIVE IV-01987" }),
      line({ id: "c", txnDate: d("2026-05-20"), amount: 2533.5, description: "COLLECTIVE IV-01987" }),
      line({ id: "e", txnDate: d("2026-04-20"), amount: 2533.5, description: "COLLECTIVE IV-01811" }),
      line({ id: "f", txnDate: d("2026-03-20"), amount: 2533.5, description: "COLLECTIVE IV-01700" }),
    ]);
    expect(out.map((r) => r.second.date)).toEqual(["2026-05-20"]);
  });

  it("pairs each line at most once", () => {
    const out = findRepeatDebits([
      line({ id: "a", txnDate: d("2026-06-08"), amount: 316.9, description: "BGS TRADING KIV260416480" }),
      line({ id: "b", txnDate: d("2026-06-08"), amount: 316.9, description: "BGS TRADING KIV260416480" }),
      line({ id: "c", txnDate: d("2026-06-09"), amount: 316.9, description: "BGS TRADING KIV260416480" }),
    ]);
    expect(out).toHaveLength(1);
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
