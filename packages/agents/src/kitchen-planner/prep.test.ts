import { describe, expect, it } from "vitest";
import { convert, prepLines, prepProposal } from "./prep";

describe("Kitchen planner K1 prep list", () => {
  it("converts and rounds up to whole batches", () => {
    expect(convert(1500, "g", "kg")).toBe(1.5);
    expect(convert(2, "l", "ml")).toBe(2000);
    expect(convert(1, "pcs", "kg")).toBeNull();
    const lines = prepLines([
      { productId: "s", name: "Sambal", baseUom: "g", yieldQty: 250, yieldUom: "g", minutes: 20 },
      { productId: "c", name: "Grilled chicken", baseUom: "pcs", yieldQty: 2, yieldUom: "kg", minutes: null },
      { productId: "x", name: "Unused", baseUom: "g", yieldQty: 1, yieldUom: "kg", minutes: null },
    ], new Map([["s", 600], ["c", 12]]));
    expect(lines).toMatchObject([
      { name: "Grilled chicken", use: 12, uom: "pcs", batches: null, batchSize: "2 kg", minutes: null },
      { name: "Sambal", use: 600, uom: "g", batches: 3, batchSize: "250 g", minutes: 60 },
    ]);
    const p = prepProposal("o", "CC001", "2026-12-24", lines, 4)!;
    expect(p.title).toBe("CC001: prep for Thursday");
    expect(p.summary).toBe("2 items, from a usual Thursday (4 of the last 4), about 60 min of prep");
    expect(p.facts[1]).toBe("Sambal: 600 g, 3 batches of 250 g");
  });
});
