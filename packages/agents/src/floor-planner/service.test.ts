import { describe, expect, it } from "vitest";
import { serviceProposal } from "./service";

describe("Floor planner FP1", () => {
  it("lists channels by outlet and calls out the slow ones", () => {
    const p = serviceProposal("2026-12-14", "week of 14 Dec", [
      { outlet: "CC003", channel: "QR table", orders: 40, medianMin: 12.6, overPct: 61, lunchOverPct: 70 },
      { outlet: "CC003", channel: "dine-in", orders: 200, medianMin: 9.6, overPct: 49, lunchOverPct: null },
      { outlet: "CC001", channel: "app pickup", orders: 5, medianMin: 20, overPct: 100, lunchOverPct: null },
    ], [{ outlet: "CC003", n: 12, rm: 410.5 }])!;
    expect(p.summary).toBe("Half or more of orders over 10 min: CC003 QR table");
    expect(p.facts[0]).toBe("CC003: dine-in 9.6 min, 49% over 10; QR table 12.6 min, 61% over 10 (70% at 12-2 PM)");
    expect(p.facts[1]).toContain("12 app or QR orders failed (RM 411)");
  });
});
