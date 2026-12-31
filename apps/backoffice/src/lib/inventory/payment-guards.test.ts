import { describe, expect, it } from "vitest";
import {
  amountMismatchesOrder,
  canReceiveOrder,
  canReceiveTransfer,
  isOverpayment,
  isPayerRole,
  paymentEffect,
  statusAfterCancelledPayment,
  missingInvoiceReason,
  moneyHasMoved,
  receiptRequirementMode,
} from "./payment-guards";

describe("receiptRequirementMode", () => {
  it("defaults to warn", () => {
    expect(receiptRequirementMode(undefined)).toBe("warn");
    expect(receiptRequirementMode("")).toBe("warn");
    expect(receiptRequirementMode("nonsense")).toBe("warn");
  });
  it("blocks only when asked explicitly", () => {
    expect(receiptRequirementMode("block")).toBe("block");
    expect(receiptRequirementMode(" BLOCK ")).toBe("block");
    expect(receiptRequirementMode("warn")).toBe("warn");
  });
});

describe("amountMismatchesOrder", () => {
  it("tolerates RM 5 on small orders", () => {
    expect(amountMismatchesOrder(104.99, 100)).toBe(false);
    expect(amountMismatchesOrder(105.01, 100)).toBe(true);
    expect(amountMismatchesOrder(95.5, 100)).toBe(false);
  });
  it("tolerates 2% on large orders", () => {
    expect(amountMismatchesOrder(1019, 1000)).toBe(false); // 1.9%
    expect(amountMismatchesOrder(1021, 1000)).toBe(true); // 2.1%
    expect(amountMismatchesOrder(980, 1000)).toBe(false);
  });
  it("is quiet on garbage input", () => {
    expect(amountMismatchesOrder(NaN, 100)).toBe(false);
    expect(amountMismatchesOrder(100, NaN)).toBe(false);
  });
});

describe("isOverpayment", () => {
  it("flags a payment that pushes amountPaid over the total", () => {
    expect(isOverpayment(50, 60, 100)).toBe(true);
    expect(isOverpayment(0, 100.5, 100)).toBe(true);
  });
  it("allows exact settlement and float noise", () => {
    expect(isOverpayment(50, 50, 100)).toBe(false);
    expect(isOverpayment(33.33, 66.67, 100)).toBe(false);
    expect(isOverpayment(0, 100.005, 100)).toBe(false);
  });
});

describe("role / status predicates", () => {
  it("payer roles", () => {
    expect(isPayerRole("OWNER")).toBe(true);
    expect(isPayerRole("MANAGER")).toBe(true);
    expect(isPayerRole("STAFF")).toBe(false);
    expect(isPayerRole(undefined)).toBe(false);
  });
  it("money-moved statuses lock number/amount", () => {
    expect(moneyHasMoved("PAID")).toBe(true);
    expect(moneyHasMoved("DEPOSIT_PAID")).toBe(true);
    expect(moneyHasMoved("PENDING")).toBe(false);
    expect(moneyHasMoved("DRAFT")).toBe(false);
  });
  it("transfer receive transitions", () => {
    expect(canReceiveTransfer("IN_TRANSIT")).toBe(true);
    expect(canReceiveTransfer("APPROVED")).toBe(true);
    expect(canReceiveTransfer("PENDING")).toBe(true);
    expect(canReceiveTransfer("RECEIVED")).toBe(false);
    expect(canReceiveTransfer("COMPLETED")).toBe(false);
    expect(canReceiveTransfer("DRAFT")).toBe(false);
    expect(canReceiveTransfer("CANCELLED")).toBe(false);
  });
  it("PO receive transitions", () => {
    expect(canReceiveOrder("SENT")).toBe(true);
    expect(canReceiveOrder("PARTIALLY_RECEIVED")).toBe(true);
    expect(canReceiveOrder("COMPLETED")).toBe(false);
    expect(canReceiveOrder("DRAFT")).toBe(false);
  });
});

describe("missingInvoiceReason", () => {
  const bill = { paymentType: "SUPPLIER", invoiceNumber: "YSIV2611-2180", dueDate: null, photoCount: 1 };
  it("lets a real invoice with its file through", () => {
    expect(missingInvoiceReason(bill)).toBeNull();
    expect(missingInvoiceReason({ ...bill, invoiceNumber: "INV-2026-0060" })).toBeNull();
  });
  it("stops our own waiting numbers, even with a delivery order photo", () => {
    expect(missingInvoiceReason({ ...bill, invoiceNumber: "GRNI-CC003-3914" })).toBe("NO_NUMBER");
    expect(missingInvoiceReason({ ...bill, invoiceNumber: "GRNI-3915", dueDate: "2027-01-10" })).toBe("NO_NUMBER");
    expect(missingInvoiceReason({ ...bill, invoiceNumber: "INV-1844" })).toBe("NO_NUMBER");
    expect(missingInvoiceReason({ ...bill, invoiceNumber: " " })).toBe("NO_NUMBER");
  });
  it("accepts INV-1234 once the due date is filled in from the paper", () => {
    expect(missingInvoiceReason({ ...bill, invoiceNumber: "INV-1844", dueDate: "2027-01-10" })).toBeNull();
  });
  it("stops a number typed in without the file", () => {
    expect(missingInvoiceReason({ ...bill, photoCount: 0 })).toBe("NO_DOCUMENT");
  });
  it("leaves staff claims and transfers alone", () => {
    expect(missingInvoiceReason({ ...bill, paymentType: "STAFF_CLAIM", invoiceNumber: "GRNI-3915" })).toBeNull();
    expect(missingInvoiceReason({ ...bill, paymentType: "INTERNAL_TRANSFER", photoCount: 0 })).toBeNull();
  });
});

describe("paymentEffect", () => {
  const bill = { amount: 300, amountPaid: 0, depositAmount: 150 };
  it("pays the bill only when the money covers it", () => {
    expect(paymentEffect(bill, 300)).toEqual({ status: "PAID", amountPaid: 300 });
    expect(paymentEffect(bill, 299.6)).toEqual({ status: "PAID", amountPaid: 300 });
  });
  it("records a deposit, a part payment and the balance", () => {
    expect(paymentEffect(bill, 150)).toEqual({ status: "DEPOSIT_PAID", amountPaid: 150 });
    expect(paymentEffect(bill, 40)).toEqual({ status: "PARTIALLY_PAID", amountPaid: 40 });
    expect(paymentEffect({ ...bill, amountPaid: 150 }, 150)).toEqual({ status: "PAID", amountPaid: 300 });
  });
});

describe("statusAfterCancelledPayment", () => {
  it("keeps a deposit that was already paid", () => {
    expect(statusAfterCancelledPayment({ amountPaid: 0, depositPaidAt: null })).toBe("PENDING");
    expect(statusAfterCancelledPayment({ amountPaid: 57.5, depositPaidAt: new Date() })).toBe("DEPOSIT_PAID");
    expect(statusAfterCancelledPayment({ amountPaid: 40, depositPaidAt: null })).toBe("PARTIALLY_PAID");
  });
});
