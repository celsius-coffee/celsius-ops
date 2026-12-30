import { describe, expect, it } from "vitest";
import { briefProposal, verifyBrief } from "../analyst/brief";
import { prepLines, prepProposal, verifyPrep } from "../kitchen-planner/prep";
import { chaseProposal, verifyChase } from "../buyer/watch";

// A1, K1 and B1's hard checks (30 Dec 2026): a card built right passes; a broken one is held.
describe("A1 morning brief check", () => {
  const rows = [
    { outlet: "Putrajaya", sales: 3200, orders: 140, usualSales: 3000, usualOrders: 130 },
    { outlet: "Shah Alam", sales: 2100.5, orders: 90, usualSales: 2000, usualOrders: 88 },
  ];
  it("passes a brief built from every outlet", () => {
    expect(verifyBrief(briefProposal("2026-12-29", "2026-12-30", rows, [], 2))).toEqual([]);
  });
  it("holds a brief missing an outlet Office lists", () => {
    expect(verifyBrief(briefProposal("2026-12-29", "2026-12-30", rows, [], 3)).join()).toMatch(/1 of Office's 3 outlets missing/);
  });
  it("holds a brief whose total is not its outlets' sum, or not for yesterday", () => {
    const p = briefProposal("2026-12-28", "2026-12-30", rows, [], 2);
    p.payload = { ...(p.payload as object), total: 1 };
    const issues = verifyBrief(p).join();
    expect(issues).toMatch(/not the sum/);
    expect(issues).toMatch(/not yesterday/);
  });
  it("holds a brief with a broken number", () => {
    const bad = [{ ...rows[0], sales: Number.NaN }];
    expect(verifyBrief(briefProposal("2026-12-29", "2026-12-30", bad, [], 1)).length).toBeGreaterThan(0);
  });
});

describe("K1 prep list check", () => {
  const items = [{ productId: "s", name: "Sambal", baseUom: "g", yieldQty: 2, yieldUom: "kg", minutes: 40 }];
  it("passes a list whose batches cover the day", () => {
    expect(verifyPrep(prepProposal("o1", "Putrajaya", "2026-12-30", prepLines(items, new Map([["s", 3500]])), 4)!)).toEqual([]);
  });
  it("holds a line whose batches don't cover the use, or overshoot", () => {
    const p = prepProposal("o1", "Putrajaya", "2026-12-30", prepLines(items, new Map([["s", 3500]])), 4)!;
    const lines = (p.payload as { lines: { batches: number }[] }).lines;
    lines[0].batches = 1;
    expect(verifyPrep(p).join()).toMatch(/don't cover/);
    lines[0].batches = 4;
    expect(verifyPrep(p).join()).toMatch(/more than one too many/);
  });
});

describe("B1 deliveries check", () => {
  const order = (id: string, total: number, deliveryDate: string) => ({ id, orderNumber: id, outlet: "Putrajaya", supplier: "S", total, status: "SENT", deliveryDate, received: false });
  it("passes a card built from its orders", () => {
    expect(verifyChase(chaseProposal([order("a", 100, "2026-12-28"), order("b", 50.5, "2026-12-27"), order("c", 400, "2026-12-01")], "2026-12-30")!)).toEqual([]);
  });
  it("holds a card whose value is not its orders' sum or lists an order twice", () => {
    const p = chaseProposal([order("a", 100, "2026-12-28")], "2026-12-30")!;
    p.amountRm = 999;
    (p.payload as { recent: string[]; recentRm: number[] }).recent.push("a");
    const issues = verifyChase(p).join();
    expect(issues).toMatch(/not the sum/);
    expect(issues).toMatch(/listed twice/);
  });
});
