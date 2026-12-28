import { describe, expect, it } from "vitest";
import { totalPerItem } from "../stock-moves";

describe("totalPerItem", () => {
  it("adds up lines for the same item and keeps one fixed order", () => {
    const lines = [
      { productId: "milk", quantity: 1000 },
      { productId: "beans", quantity: 250 },
      { productId: "milk", quantity: -200 },
    ];
    expect(totalPerItem(lines)).toEqual([
      { productId: "beans", quantity: 250 },
      { productId: "milk", quantity: 800 },
    ]);
  });

  it("refuses a quantity that is not a number", () => {
    expect(() => totalPerItem([{ productId: "milk", quantity: Number("abc") }])).toThrow("milk");
  });
});
