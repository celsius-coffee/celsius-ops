import { describe, expect, it } from "vitest";
import { countGaps, countProposal, disciplineProposal, lossProposal, reasonFor, transferProposal, useFirstProposals, type ItemMoves } from "./checks";

const m = (o: Partial<ItemMoves>): ItemMoves => ({
  productId: "milk", item: "Fresh milk", baseUom: "ml", lastCount: 10_000, counted: 4_000, received: 20_000, transfersIn: 0, transfersOut: 0,
  losses: 0, recipeUse: 20_000, cost: 0.007, billedNotReceived: 0, ...o,
});

describe("S1 count check", () => {
  it("works out what should be there from the records, not the system balance", () => {
    const { gaps } = countGaps([m({})]);
    expect(gaps[0].expected).toBe(10_000);
    expect(gaps[0].gap).toBe(-6_000);
    expect(gaps[0].rm).toBeCloseTo(-42);
    expect(gaps[0].reason).toContain("no waste was recorded");
  });
  it("names the likeliest reason", () => {
    expect(reasonFor(m({ billedNotReceived: 1 }), 5)).toContain("billed but never received");
    expect(reasonFor(m({ recipeUse: null }), -5)).toContain("no recipe uses it");
    expect(reasonFor(m({ losses: 500 }), -5)).toContain("beyond the waste recorded");
  });
  it("keeps unit slips out of the loss total", () => {
    const p = countProposal({ countId: "c1", outletId: "o", outlet: "Conezion", countDate: "2026-12-22", lastCountDate: "2026-11-30", countedBy: "Aina" }, [
      m({}),
      m({ productId: "chop", item: "Chicken chop", baseUom: "kg", lastCount: 20, counted: 10, received: 800, recipeUse: 10, cost: 25 }),
    ])!;
    expect(p.summary).toBe("RM 42.00 short and RM 0.00 over since the count on 30 Nov, 1 item worth looking at, 1 likely unit slip");
    expect(p.amountRm).toBeCloseTo(42);
    expect(p.facts[1]).toContain("Likely a unit slip");
  });
  it("skips items with no earlier count, and a first count altogether", () => {
    expect(countGaps([m({ lastCount: null })])).toMatchObject({ checked: 0, skipped: 1 });
    expect(countProposal({ countId: "c", outletId: "o", outlet: "Nilai", countDate: "2026-12-22", lastCountDate: null, countedBy: "A" }, [])).toBeNull();
  });
});

describe("S2 count discipline", () => {
  it("lists overdue and missing full counts, counts done alone or finalised by staff, and lines with no reason", () => {
    const p = disciplineProposal("2026-12-23", [
      { outlet: "IOI Mall", lastFull: null, alone: [], unreviewed: 0, staffFinalised: 0, noReason: { lines: 0, of: 0 } },
      { outlet: "Conezion", lastFull: "2026-11-01", alone: [{ date: "2026-12-20", by: "Aina" }], unreviewed: 1, staffFinalised: 2, noReason: { lines: 40, of: 40 } },
      { outlet: "Tamarind", lastFull: "2026-12-01", alone: [], unreviewed: 0, staffFinalised: 0, noReason: { lines: 0, of: 3 } },
    ])!;
    expect(p.facts).toEqual([
      "IOI Mall: no full count on record. Count everything this week",
      "Conezion: last full count 1 Nov, 52 days ago. Count everything this week",
      "Conezion: the count on 20 Dec was counted and finalised by Aina alone. A second person should count with them",
      "Conezion: 1 count waiting more than 2 days for a manager's review",
      "Conezion: 2 counts finalised by staff, not a manager. A manager should review before a count is final",
      "Conezion: 40 of 40 lines off the system have no reason. Give each a reason when the count is reviewed",
    ]);
  });
});

describe("S3 losses", () => {
  it("adds up the week by outlet and calls out theft and missing photos", () => {
    const p = lossProposal("2026-12-14", "week of 14 Dec to 20 Dec", [
      { outlet: "Shah Alam", type: "WASTAGE", item: "Croissant", rm: 60, photo: false, reason: null },
      { outlet: "Shah Alam", type: "THEFT", item: "Oat milk", rm: 30, photo: true, reason: "carton missing" },
    ])!;
    expect(p.attention).toBe("danger");
    expect(p.facts[0]).toBe("Theft recorded at Shah Alam: Oat milk, RM 30.00 (carton missing)");
    expect(p.facts.at(-1)).toBe("1 loss of RM 20 or more had no photo");
  });
});

describe("S4 transfers", () => {
  it("lists transfers older than 2 days not received", () => {
    const now = new Date("2026-12-23T02:00:00Z");
    const p = transferProposal("2026-12-23", now, [
      { id: "t1", from: "Conezion", to: "Tamarind", status: "PENDING", createdAt: "2026-12-10T03:00:00Z", rm: 250, items: 3 },
      { id: "t2", from: "Conezion", to: "Tamarind", status: "PENDING", createdAt: "2026-12-22T03:00:00Z", rm: 50, items: 1 },
    ])!;
    expect(p.summary).toBe("1 transfer older than 2 days not received at the other end");
  });
});

describe("S5 use first", () => {
  it("gives each outlet its own list, past dates first", () => {
    const ps = useFirstProposals("2026-12-23", [
      { outletId: "a", outlet: "Conezion", item: "Cream", qty: 2, uom: "L", expiry: "2026-12-24" },
      { outletId: "a", outlet: "Conezion", item: "Milk", qty: 6, uom: "L", expiry: "2026-12-22" },
    ]);
    expect(ps).toHaveLength(1);
    expect(ps[0].facts[0]).toContain("Past its date");
  });
});
