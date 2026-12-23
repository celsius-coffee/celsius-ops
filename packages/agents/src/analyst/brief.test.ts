import { describe, expect, it } from "vitest";
import { briefProposal, median } from "./brief";

describe("Analyst A1 morning brief", () => {
  it("compares each outlet with its usual weekday and lists what is waiting", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    const p = briefProposal("2026-12-22", "2026-12-23", [
      { outlet: "CC001", sales: 4600, orders: 115, usualSales: 4000, usualOrders: 100 },
      { outlet: "CC002", sales: 3000, orders: 90, usualSales: 3000, usualOrders: 90 },
      { outlet: "Nilai", sales: 0, orders: 0, usualSales: 0, usualOrders: 0 },
    ], [
      { agent: "Payables", open: 12, urgent: 5, top: ["Pastry World: possibly paid twice"] },
      { agent: "Buyer", open: 1, urgent: 0, top: [] },
    ]);
    expect(p.title).toBe("Morning brief, Tuesday 22 Dec");
    expect(p.summary).toBe("RM 7,600 net sales, +9% on a usual Tuesday; 13 cards waiting, 5 urgent");
    expect(p.facts[0]).toBe("CC001: RM 4,600, 115 orders, RM 40 an order (+15% on its usual RM 4,000)");
    expect(p.facts[2]).toBe("Payables: 12 cards waiting, 5 urgent (Pastry World: possibly paid twice)");
    expect(p.facts).toHaveLength(4);
  });
});
