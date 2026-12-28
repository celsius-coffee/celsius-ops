import { describe, expect, it, vi } from "vitest";
import {
  billClaimant,
  billLineRows,
  billOrderType,
  billReference,
  isStandaloneBill,
  nextBillRef,
  nextPlaceholderNumber,
  withNumberRetry,
} from "../bills";

const taken = Object.assign(new Error("Unique constraint failed"), { code: "P2002" });

describe("telling the two kinds of bill apart", () => {
  it("is standalone only with its own reference and no order", () => {
    expect(isStandaloneBill({ orderId: null, billRef: "PC-CC001-0001" })).toBe(true);
    expect(isStandaloneBill({ orderId: "o1", billRef: null })).toBe(false);
    // A loose supplier bill (e.g. captured from chat) is neither.
    expect(isStandaloneBill({ orderId: null, billRef: null })).toBe(false);
  });

  it("reads the type from the order when there is one, else from the bill", () => {
    expect(billOrderType({ order: { orderType: "PURCHASE_ORDER" }, paymentType: "SUPPLIER" })).toBe("PURCHASE_ORDER");
    expect(billOrderType({ billRef: "PC-1", paymentType: "STAFF_CLAIM" })).toBe("PAY_AND_CLAIM");
    expect(billOrderType({ billRef: "PC-1", paymentType: "SUPPLIER" })).toBe("PAYMENT_REQUEST");
    expect(billOrderType({ billRef: null, paymentType: "SUPPLIER" })).toBeNull();
  });

  it("finds the claimant and the number on old and new bills", () => {
    const aina = { name: "Aina" };
    expect(billClaimant({ claimedBy: aina })).toBe(aina);
    expect(billClaimant({ claimedBy: null, order: { claimedBy: aina } })).toBe(aina);
    expect(billClaimant({ order: null })).toBeNull();
    expect(billReference({ billRef: "PC-CC001-0002" })).toBe("PC-CC001-0002");
    expect(billReference({ billRef: null, order: { orderNumber: "PO-1" } })).toBe("PO-1");
  });
});

describe("numbers", () => {
  const lastNumber = (last: number | null) => ({ $queryRaw: vi.fn().mockResolvedValue([{ last }]) }) as never;

  it("carries on from the last number, or starts at 0001", async () => {
    expect(await nextBillRef(lastNumber(672), "CC001")).toBe("PC-CC001-0673");
    expect(await nextBillRef(lastNumber(null), "CF Nilai")).toBe("PC-CF Nilai-0001");
    expect(await nextBillRef(lastNumber(9999), "CC001")).toBe("PC-CC001-10000");
  });

  it("leaves an outlet code out of a placeholder when the pattern would not recognise it", async () => {
    expect(await nextPlaceholderNumber(lastNumber(4015), "CC002")).toBe("GRNI-CC002-4016");
    expect(await nextPlaceholderNumber(lastNumber(4015), "CF Nilai")).toBe("GRNI-4016");
  });

  it("repeats the whole create when a number was taken, but not for other errors", async () => {
    const run = vi.fn().mockRejectedValueOnce(taken).mockResolvedValue("saved");
    expect(await withNumberRetry(run)).toBe("saved");
    expect(run).toHaveBeenCalledTimes(2);

    const broken = vi.fn().mockRejectedValue(new Error("connection lost"));
    await expect(withNumberRetry(broken)).rejects.toThrow("connection lost");
    expect(broken).toHaveBeenCalledTimes(1);

    const alwaysTaken = vi.fn().mockRejectedValue(taken);
    await expect(withNumberRetry(alwaysTaken, 3)).rejects.toBe(taken);
    expect(alwaysTaken).toHaveBeenCalledTimes(3);
  });
});

describe("billLineRows", () => {
  it("numbers lines in order, names them, and works out each amount", async () => {
    const tx = { product: { findMany: vi.fn().mockResolvedValue([{ id: "p1", name: "Fresh milk" }]) } } as never;
    const rows = await billLineRows(tx, [
      { productId: "p1", productPackageId: "k1", quantity: 3, unitPrice: 7.5 },
      { productId: "gone", quantity: 1, unitPrice: 2 },
    ]);
    expect(rows.map((r) => [r.lineNo, r.description, r.productPackageId, r.amount])).toEqual([
      [1, "Fresh milk", "k1", 22.5],
      [2, "Unknown item", null, 2],
    ]);
  });
});
