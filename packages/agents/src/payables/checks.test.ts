import { describe, expect, it } from "vitest";
import { billNumbers, noBillProposal, openProposal, paidTwice, twiceProposal, warnedProposal, type PaidBill } from "./checks";

const bill = (o: Partial<PaidBill>): PaidBill => ({ id: "x", number: "1", supplierId: "s", supplier: "NYC Treats", outlet: "CC001", amount: 100, paidAt: "2026-11-01", bankLines: [], ...o });

describe("Payables P1: paid twice", () => {
  it("splits and cleans bill numbers", () => {
    expect(billNumbers("1255, 1258")).toEqual(["1255", "1258"]);
    expect(billNumbers("26-0945, 0938a")).toEqual(["260945", "0938"]);
    expect(billNumbers("INU-26-25764/25815")).toEqual(["inu2625764", "25815"]);
    expect(billNumbers("IVCT-00013371A")).toEqual(["ivct00013371"]);
  });
  it("finds two transfers on one bill", () => {
    const c = paidTwice([bill({ id: "a", amount: 341.04, bankLines: [{ amount: 341.04, date: "2026-10-02" }, { amount: 341.04, date: "2026-10-02" }] })]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: "two-transfers", extra: 341.04 });
    const p = twiceProposal(c[0]);
    expect(p.key).toBe("payables:twice:transfers:a");
    expect(p.attention).toBe("danger");
  });
  it("ignores a split payment that adds up to the bill", () => {
    expect(paidTwice([bill({ amount: 200, bankLines: [{ amount: 100, date: "2026-10-01" }, { amount: 100, date: "2026-10-02" }] })])).toEqual([]);
  });
  it("finds one bill number inside two paid bills of the same supplier", () => {
    const c = paidTwice([
      bill({ id: "a", number: "1255", amount: 457, paidAt: "2026-10-01" }),
      bill({ id: "b", number: "1255, 1258", amount: 457, paidAt: "2026-10-05" }),
      bill({ id: "c", number: "1255", supplierId: "other", supplier: "Other" }),
    ]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ kind: "same-number", number: "1255" });
    expect(twiceProposal(c[0]).key).toBe("payables:twice:number:b");
  });
});

describe("Payables P2-P4", () => {
  it("lists serious warnings and only counts look-alikes", () => {
    const p = warnedProposal("2026-12-22", [
      { id: "a", number: "1", supplier: "A", outlet: "CC001", amount: 500, flags: ["BANK_MISMATCH"] },
      { id: "b", number: "2", supplier: "B", outlet: "CC001", amount: 80, flags: ["DUPLICATE_SUSPECT"] },
      { id: "c", number: "3", supplier: "C", outlet: "CC001", amount: 10, flags: ["SUPERSEDED_PLACEHOLDER"] },
    ])!;
    expect(p.summary).toBe("1 bill paid with a warning open, RM 500.00");
    expect(p.facts[0]).toContain("paid to a different account");
    expect(p.facts[1]).toContain("1 more bill");
    expect(warnedProposal("2026-12-22", [])).toBeNull();
  });
  it("sorts open bills into paid-not-marked, overdue and old", () => {
    const p = openProposal("2026-12-21", "2026-12-23", [
      { id: "a", number: "1", supplier: "Yow Seng", outlet: "CC001", amount: 1000, issued: "2026-09-01", due: null, bankLinked: false, received: false },
      { id: "b", number: "2", supplier: "Yow Seng", outlet: "CC001", amount: 500, issued: "2026-09-10", due: null, bankLinked: true, received: true },
      { id: "c", number: "3", supplier: "Ad-hoc", outlet: "CC002", amount: 1150, issued: "2026-12-01", due: "2026-12-08", bankLinked: false, received: true },
      { id: "d", number: "4", supplier: "JG", outlet: "CC003", amount: 300, issued: "2026-12-20", due: null, bankLinked: false, received: true },
    ])!;
    expect(p.facts[0]).toContain("the bank shows it paid");
    expect(p.facts[1]).toContain("was due 8 Dec");
    expect(p.facts[2]).toMatch(/^Yow Seng: 1 bill, RM 1,000.00, oldest 1 Sep, 1 with no delivery received/);
    expect(p.facts.at(-1)).toBe("3 of 4 open bills have no due date, so none of them can show as late");
    expect(p.attention).toBe("warn");
  });
  it("lists payments with no bill, biggest first", () => {
    const p = noBillProposal("2026-12-15", "week of 15 Dec", [
      { id: "1", date: "2026-12-16", description: "IBG YOW SENG", amount: 300, category: "RAW_MATERIALS", outlet: null },
      { id: "2", date: "2026-12-17", description: "DUITNOW BGS", amount: 900, category: "RAW_MATERIALS", outlet: "CC001" },
    ])!;
    expect(p.facts[0]).toContain("RM 900.00, CC001");
    expect(p.attention).toBe("warn");
  });
});
