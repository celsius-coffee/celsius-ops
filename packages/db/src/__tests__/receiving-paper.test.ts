import { describe, expect, it } from "vitest";
import { isWaitingForInvoice, paperUse, parseDeliveryPaper, recordedDeliveries, type ScoredDelivery } from "../receiving-paper";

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

describe("deliveries recorded, for the allowance", () => {
  const at = (d: string) => new Date(`2027-01-${d}:00+08:00`);
  const row = (x: Partial<ScoredDelivery> = {}): ScoredDelivery => ({ receivedAt: at("10T10:00"), paperRead: { status: "read" }, orderId: null, invoiceId: null, invoice: null, ...x });
  const bill = (issued: string, paymentType = "SUPPLIER") => ({ paperRead: null, invoiceId: "b1", invoice: { issueDate: at(issued), paymentType } });
  const rate = (rows: ScoredDelivery[], now = at("20T10:00")) => recordedDeliveries(rows, at("03T00:00"), at("31T23:59"), now);

  it("counts a photographed delivery as recorded, and one entered from the bill as missed", () => {
    expect(rate([row(), row({ paperRead: { status: "failed" } }), row(bill("09T00:00"))])).toEqual({ done: 2, total: 3 });
  });
  it("goes by the bill's date, and ignores staff claims and days outside the window", () => {
    expect(rate([row(bill("02T00:00")), row(bill("09T00:00", "STAFF_CLAIM")), row({ receivedAt: at("02T10:00") })])).toEqual({ done: 0, total: 0 });
  });
  it("counts goods with both a photo and a bill once, and a second photo not at all", () => {
    expect(rate([row({ invoiceId: "b1", invoice: bill("09T00:00").invoice }), row(bill("09T00:00")), row({ paperRead: { status: "read", alreadyIn: "delivery" } })])).toEqual({ done: 1, total: 1 });
  });
  it("needs the count when the order was found at the door, after a day to do it", () => {
    const found = { status: "read", matchedAt: at("10T10:01").toISOString(), countedAt: null };
    expect(rate([row({ paperRead: found })])).toEqual({ done: 0, total: 1 });
    expect(rate([row({ paperRead: found })], at("10T12:00"))).toEqual({ done: 0, total: 0 });
    expect(rate([row({ paperRead: { ...found, countedAt: at("10T11:00").toISOString() } })])).toEqual({ done: 1, total: 1 });
    // The Office found the order later, so staff were never asked to count.
    expect(rate([row({ paperRead: { ...found, matchedAt: at("11T09:00").toISOString() } })])).toEqual({ done: 1, total: 1 });
  });
});
