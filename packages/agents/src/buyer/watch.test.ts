import { describe, expect, it } from "vitest";
import { chaseProposal, onTimeOf, priceChanges, priceProposal, scoreSuppliers, scorecardProposal, shortProposal, singleSourceProposal, type OpenOrder, type ScoreOrder } from "./watch";

const today = "2026-12-23";
const order = (o: Partial<OpenOrder>): OpenOrder => ({
  id: "o", orderNumber: "PO-CON-0001", outlet: "Conezion", supplier: "Elite Pac", total: 100, status: "AWAITING_DELIVERY",
  deliveryDate: "2026-12-21", received: false, ...o,
});

describe("B1 deliveries not received", () => {
  it("lists recent late orders one by one and counts the old backlog", () => {
    const p = chaseProposal([
      order({ id: "a" }),
      order({ id: "b", received: true }),
      order({ id: "c", deliveryDate: "2026-12-23" }),
      order({ id: "d", deliveryDate: "2026-09-10", total: 400 }),
      order({ id: "e", status: "COMPLETED" }),
    ], today)!;
    expect(p.payload).toMatchObject({ recent: ["a"], backlog: 1, backlogRm: 400 });
    expect(p.facts[0]).toContain("due Mon 21 Dec, nothing received");
    expect(p.facts[1]).toBe("1 order (RM 400.00) are more than 7 days past their day and still open: receive them if they came, cancel them if not");
    expect(p.attention).toBe("warn");
  });
  it("says nothing when everything due was received", () => {
    expect(chaseProposal([order({ received: true })], today)).toBeNull();
  });
});

describe("B2 price watch", () => {
  const l = (unitPrice: number, at: string, key = "onion") => ({ supplierId: "s", supplier: "Yow Seng", key, item: "Onion 10kg", unitPrice, at, orderNumber: `PO-${at}` });
  it("reads changes from the order lines, keeps typing slips apart, and asks for a quote on a second rise", () => {
    const changes = priceChanges([l(30, "2026-09-01"), l(34, "2026-10-01"), l(40, "2026-12-15"), l(0.55, "2026-12-01", "box"), l(620, "2026-12-16", "box")]);
    expect(changes.map((c) => Math.round(c.pct))).toEqual([13, 18, 112627]);
    const p = priceProposal("2026-12-14", "2026-12-14", changes)!;
    expect(p.summary).toBe("1 item up 10% or more, 1 for the second time in 90 days; 1 price that looks mistyped");
    expect(p.facts[0]).toContain("Likely a unit or typing mistake");
    expect(p.facts[1]).toContain("Ask another supplier for a quote");
  });
  it("ignores small moves", () => expect(priceProposal("w", "2026-12-14", priceChanges([l(30, "2026-12-01"), l(31, "2026-12-15")]))).toBeNull());
});

describe("B3 short delivery", () => {
  it("flags lines 10% short when worth RM 50 or more", () => {
    const d = { receivingId: "r1", orderNumber: "PO-1", outlet: "Tamarind", supplier: "Beans & Co", receivedAt: "x",
      lines: [{ item: "Beans 1kg", ordered: 10, received: 8, unitPrice: 60, reason: "supplier short" }, { item: "Lids", ordered: 100, received: 98, unitPrice: 0.1, reason: null }] };
    const p = shortProposal(d)!;
    expect(p.summary).toBe("PO-1 to Tamarind: 1 line short, RM 120.00");
    expect(shortProposal({ ...d, lines: [{ item: "Lids", ordered: 100, received: 50, unitPrice: 0.5, reason: null }] })).toBeNull();
  });
});

describe("B4 scorecard", () => {
  const so = (o: Partial<ScoreOrder>): ScoreOrder => ({ supplierId: "s", supplier: "Elite Pac", expected: "2026-11-10", firstReceived: "2026-11-10", closed: false, lines: [{ ordered: 10, received: 10, unitPrice: 5 }], ...o });
  it("counts on time only for due orders with a day set", () => {
    expect(onTimeOf(so({ firstReceived: "2026-11-11" }), "2026-12-01")).toBe(false);
    expect(onTimeOf(so({ firstReceived: null }), "2026-12-01")).toBe(false);
    expect(onTimeOf(so({ firstReceived: null, closed: true }), "2026-12-01")).toBeNull();
    expect(onTimeOf(so({ expected: null }), "2026-12-01")).toBeNull();
  });
  it("scores on time and complete, worst first, and calls out a second month below", () => {
    const scores = scoreSuppliers([
      so({}), so({ firstReceived: "2026-11-12", lines: [{ ordered: 10, received: 5, unitPrice: 5 }] }),
      so({ supplierId: "b", supplier: "Beans & Co" }),
    ], "2026-12-01");
    expect(scores[0]).toMatchObject({ supplier: "Elite Pac", misses: ["on time", "complete"] });
    expect(scores[0].onTime.pct).toBe(50);
    expect(scores[0].complete.pct).toBe(75);
    const p = scorecardProposal("2026-11", scores, new Set(["s"]))!;
    expect(p.attention).toBe("danger");
    expect(p.facts[0]).toBe("Talk to Elite Pac: below target two months running (on time, complete)");
  });
});

describe("B5 one supplier", () => {
  it("lists big items with one supplier and none other listed", () => {
    const p = singleSourceProposal("2026-12", [
      { productId: "a", item: "Oat milk", spend: 4000, suppliers: [{ id: "s", name: "Oatside" }], listedElsewhere: 0 },
      { productId: "b", item: "Cups", spend: 5000, suppliers: [{ id: "s", name: "Elite Pac" }], listedElsewhere: 1 },
      { productId: "c", item: "Salt", spend: 50, suppliers: [{ id: "s", name: "Mydin" }], listedElsewhere: 0 },
    ])!;
    expect(p.payload).toEqual({ items: ["a"] });
  });
});
