import { describe, expect, it } from "vitest";
import { isWaitingForInvoice, paperUse, parseDeliveryPaper } from "../receiving-paper";

describe("delivery paper", () => {
  it("never puts a delivery order on the bill", () => {
    expect(paperUse("DO", "GRNI-CC003-3914")).toEqual({ attach: false, read: false });
  });
  it("reads an invoice into either kind of waiting bill", () => {
    expect(paperUse("INVOICE", "GRNI-CC003-3914")).toEqual({ attach: true, read: true });
    expect(paperUse("BOTH", "INV-1844")).toEqual({ attach: true, read: true });
  });
  it("keeps the old behaviour for apps that don't say", () => {
    expect(paperUse(null, "GRNI-CC003-3914")).toEqual({ attach: true, read: false });
    expect(paperUse(null, "INV-1844")).toEqual({ attach: true, read: true });
  });
  it("ignores unknown values", () => {
    expect(parseDeliveryPaper("invoice")).toBeNull();
    expect(parseDeliveryPaper("DO")).toBe("DO");
  });
  it("knows both kinds of waiting bill, and leaves a dated or started one alone", () => {
    const row = { invoiceNumber: "GRNI-CC003-3914", dueDate: null, status: "PENDING" };
    expect(isWaitingForInvoice(row)).toBe(true);
    expect(isWaitingForInvoice({ ...row, invoiceNumber: "INV-1844" })).toBe(true);
    expect(isWaitingForInvoice({ ...row, invoiceNumber: "YSIV2611-2180" })).toBe(false);
    expect(isWaitingForInvoice({ ...row, invoiceNumber: "INV-2026-0060" })).toBe(false);
    expect(isWaitingForInvoice({ ...row, dueDate: new Date() })).toBe(false);
    expect(isWaitingForInvoice({ ...row, status: "INITIATED" })).toBe(false);
  });
});
