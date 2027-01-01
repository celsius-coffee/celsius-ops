import { describe, expect, it } from "vitest";
import { poAfterReceipts, type PoLine, type ReceivedLine } from "../po-receipt";

const milk: PoLine = { id: "milk", productId: "m", productPackageId: "btl", factor: 1000, quantity: 10, unitPrice: 10 };
const cups: PoLine = { id: "cups", productId: "c", productPackageId: "box", factor: 50, quantity: 5, unitPrice: 4 };
const got = (receivedQty: number, more: Partial<ReceivedLine> = {}): ReceivedLine => ({ productId: "m", productPackageId: "btl", factor: 1000, orderedQty: 10, receivedQty, ...more });

describe("poAfterReceipts", () => {
  it("keeps the delivery charge in the total", () => {
    expect(poAfterReceipts([milk], [got(10)], 20)).toMatchObject({ total: 120, stillToCome: false });
  });
  it("stays open after a short delivery and closes with the balance", () => {
    expect(poAfterReceipts([milk], [got(6)], 0)).toMatchObject({ total: 60, stillToCome: true });
    // The PO now says 6; the first delivery remembers that 10 were ordered.
    expect(poAfterReceipts([{ ...milk, quantity: 6 }], [got(6), got(4, { orderedQty: 6 })], 0)).toMatchObject({ total: 100, stillToCome: false });
  });
  it("stays open while a line has not been counted", () => {
    expect(poAfterReceipts([milk, cups], [got(10)], 0)).toMatchObject({ total: 120, stillToCome: true });
  });
  it("counts a line that didn't come as nothing", () => {
    const none = got(0, { productId: "c", productPackageId: "box", factor: 50, orderedQty: 5 });
    expect(poAfterReceipts([milk, cups], [got(10), none], 0)).toMatchObject({ total: 100, stillToCome: true });
  });
  it("matches a delivery in another package to the only line for that item", () => {
    const carton = got(1, { productPackageId: "ctn", factor: 10000, orderedQty: 1 });
    expect(poAfterReceipts([milk], [carton], 0)).toMatchObject({ total: 100, stillToCome: false });
  });
});
