import { describe, expect, it } from "vitest";
import { toHistory, type MovementRow } from "./stock-history";

const row = (over: Partial<MovementRow>): MovementRow => ({
  id: "1", productId: "milk", product: "Fresh milk", unit: "ml", reason: "SOLD",
  delta: -200, before: 1000, after: 800, moves: 1, by: null, note: null, at: new Date("2026-12-28T04:00:00Z"), ...over,
});

describe("stock history lines", () => {
  it("says how much more was taken than the system had", () => {
    const [line] = toHistory([row({ delta: -300, before: 100, after: 0 })]);
    expect(line).toMatchObject({ change: -100, short: 200 });
  });

  it("does not call a low count a shortage", () => {
    const [line] = toHistory([row({ reason: "COUNTED", delta: -300, before: 1000, after: 700 })]);
    expect(line).toMatchObject({ change: -300, short: null });
  });

  it("points out a balance that changed with nothing recorded", () => {
    const [newest, oldest] = toHistory([
      row({ id: "2", before: 900, after: 700 }),
      row({ id: "1", before: 1000, after: 800 }),
    ]);
    expect(newest.unrecorded).toBe(100);
    expect(oldest.unrecorded).toBeNull();
  });

  it("compares each item only with itself", () => {
    const lines = toHistory([row({ id: "3" }), row({ id: "2", productId: "beans", before: 5, after: 4 }), row({ id: "1", before: 1200, after: 1000 })]);
    expect(lines.map((l) => l.unrecorded)).toEqual([null, null, null]);
  });
});
