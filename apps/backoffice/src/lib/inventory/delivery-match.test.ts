import { describe, expect, it } from "vitest";
import { compareBill, documentDigits, lineKey, linkLines, pickMatch, pickOrder, sameDocumentNumber, type DeliverySide, type ReadLine } from "./delivery-match";

const day = (d: number) => new Date(`2027-01-${String(d).padStart(2, "0")}T04:00:00Z`);
const delivery: DeliverySide = { supplierId: "s1", outletId: "o1", number: "IVCT-16222", date: day(5), total: 100, productIds: ["milk", "oat"], paper: "INVOICE" };
const bill = { supplierId: "s1", outletId: "o1", number: "IVCT-00016222", date: day(6), total: 999, productIds: [] as string[] };

describe("document numbers", () => {
  it("ignores prefix, punctuation and leading zeros", () => {
    expect(sameDocumentNumber("IVCT-16222", "IVCT-00016222")).toBe(true);
    expect(sameDocumentNumber("26-0677", "26 0677")).toBe(true);
    expect(sameDocumentNumber("IV6440", "IV6441")).toBe(false);
  });
  it("never compares our own placeholders or very short numbers", () => {
    expect(documentDigits("GRNI-CC001-0071")).toBeNull();
    expect(documentDigits("INV-1844")).toBeNull();
    expect(sameDocumentNumber("12", "12")).toBe(false);
    expect(sameDocumentNumber(null, null)).toBe(false);
  });
});

describe("matching a bill to a delivery", () => {
  it("is certain on supplier, outlet and number", () => {
    expect(compareBill(bill, delivery)).toBe("same");
  });
  it("asks when the same number went to another outlet", () => {
    expect(compareBill({ ...bill, outletId: "o2" }, delivery)).toBe("maybe");
  });
  it("never matches another supplier, or no supplier", () => {
    expect(compareBill({ ...bill, supplierId: "s2" }, delivery)).toBe("no");
    expect(compareBill({ ...bill, supplierId: null }, { ...delivery, supplierId: null })).toBe("no");
  });
  it("keeps two invoices with different numbers apart, even with the same total", () => {
    expect(compareBill({ ...bill, number: "IVCT-16300", total: 100 }, delivery)).toBe("no");
  });
  it("asks about a delivery order with the same items or total within 7 days", () => {
    const d: DeliverySide = { ...delivery, number: "DO-555", paper: "DO" };
    expect(compareBill({ ...bill, productIds: ["milk"] }, d)).toBe("maybe");
    expect(compareBill({ ...bill, total: 100 }, d)).toBe("maybe");
    expect(compareBill({ ...bill, productIds: ["beef"] }, d)).toBe("no");
    expect(compareBill({ ...bill, productIds: ["milk"], date: day(20) }, d)).toBe("no");
  });
  it("is only certain with exactly one match, and otherwise picks the nearest", () => {
    const grade = () => "same" as const;
    expect(pickMatch([3], grade, (n) => n)).toEqual({ match: 3, certain: true });
    expect(pickMatch([3, 1], grade, (n) => n)).toEqual({ match: 1, certain: false });
    expect(pickMatch([3], () => "maybe", (n) => n)).toEqual({ match: 3, certain: false });
    expect(pickMatch([3], () => "no", (n) => n)).toBeNull();
  });
});

describe("linking lines to items", () => {
  const ctx = {
    remembered: new Map([[lineKey("F.Milk 1L", "CTN"), { productId: "milk", productPackageId: "ctn" }]]),
    supplierProducts: new Set(["milk"]),
    packages: new Map([["milk", ["btl", "ctn"]], ["beef", []]]),
  };
  const line: ReadLine = { text: "Fresh milk", quantity: 2, uom: "btl", unitPrice: null, productId: "milk", productPackageId: "btl", sure: true };
  const state = (l: Partial<ReadLine>) => linkLines([{ ...line, ...l }], ctx)[0];

  it("links a sure line for an item the supplier sells", () => {
    expect(state({})).toMatchObject({ state: "linked", by: "system", productId: "milk", productPackageId: "btl" });
  });
  it("leaves it to the Office when unsure, uncounted, or not this supplier's item", () => {
    expect(state({ sure: false })).toMatchObject({ state: "open", productId: "milk" });
    expect(state({ quantity: 0 })).toMatchObject({ state: "open", quantity: null });
    expect(state({ productId: "beef", productPackageId: null }).state).toBe("open");
  });
  it("never uses a package of another item, or an item that isn't active", () => {
    expect(state({ productPackageId: "box" })).toMatchObject({ state: "open", productPackageId: null });
    expect(state({ productId: "gone" })).toMatchObject({ state: "open", productId: null });
  });
  it("uses what a person chose for the same wording before", () => {
    expect(linkLines([{ text: "f milk 1l", quantity: 1, uom: "ctn", unitPrice: null, productId: null, productPackageId: null, sure: false }], ctx)[0])
      .toMatchObject({ state: "linked", productId: "milk", productPackageId: "ctn" });
  });
});

describe("finding the order for a delivery", () => {
  const order = (id: string, productIds: string[], d = 4, billNumbers: string[] = []) => ({ id, number: `CC-CC001-${id}`, date: day(d), productIds, billNumbers });
  const paper = { poNumber: null, documentNumber: "DO-555", date: day(5), productIds: ["milk", "oat"], openLines: 0 };
  const pick = (orders: ReturnType<typeof order>[], p = {}) => {
    const r = pickOrder(orders, { ...paper, ...p });
    return r && [r.order.id, r.certain];
  };
  it("takes the order that shares the items", () => {
    expect(pick([order("0101", ["milk", "oat"]), order("0102", ["beef"])])).toEqual(["0101", true]);
    expect(pick([order("0101", ["milk"]), order("0102", ["milk", "oat"])])).toEqual(["0102", true]);
  });
  it("goes by our order number or the number of the order's bill first", () => {
    expect(pick([order("0101", ["milk", "oat"]), order("0102", ["beef"])], { poNumber: "cc cc001 0102" })).toEqual(["0102", true]);
    expect(pick([order("0101", ["milk", "oat"]), order("0102", ["beef"], 4, ["00555"])])).toEqual(["0102", true]);
  });
  it("finds no order when nothing is shared, and none when none is open", () => {
    expect(pick([order("0101", ["beef"])])).toBeNull();
    expect(pick([])).toBeNull();
    expect(pick([], { poNumber: "CC-CC001-0101" })).toBeNull();
  });
  it("asks when two orders fit equally, when little is shared, or when lines aren't known yet", () => {
    expect(pick([order("0101", ["milk", "oat"], 1), order("0102", ["milk", "oat"], 4)])).toEqual(["0102", false]);
    expect(pick([order("0101", ["milk", "beef", "egg", "jam"])], { productIds: ["milk", "oat", "tea"] })).toEqual(["0101", false]);
    expect(pick([order("0101", ["beef"])], { openLines: 1 })).toEqual(["0101", false]);
  });
});
