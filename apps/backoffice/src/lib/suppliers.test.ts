import { describe, expect, it } from "vitest";
import { bankShort, deliversText, matchesSupplier, missingDetails, missingText, wePayText, type SupplierFacts } from "./suppliers";

const s: SupplierFacts = {
  name: "Test Dairy", code: "TD1", location: "Bangi", phone: "+60120000123", email: "a@example.com", status: "ACTIVE", leadTimeDays: 1,
  deliveryDays: [], paymentTerms: "", bankName: "Maybank", bankAccountNumber: "1234 5678 9012", depositPercent: null, depositTermsDays: null,
  products: [{ name: "Fresh milk" }],
};

describe("suppliers", () => {
  it("lists what is missing, and nothing for a supplier we stopped using", () => {
    expect(missingDetails(s)).toEqual([]);
    const bare = { ...s, phone: " ", email: "", bankAccountNumber: null, products: [] };
    expect(missingDetails(bare)).toEqual(["No phone", "No bank account", "No price list", "No email"]);
    expect(missingText(bare)).toBe("No phone, no bank account, no price list, no email");
    expect(missingDetails({ ...bare, status: "INACTIVE" })).toEqual([]);
  });
  it("shows only the last four digits of an account", () => {
    expect(bankShort(s)).toBe("Maybank, ends 9012");
    expect(bankShort({ bankName: "Maybank", bankAccountNumber: "123" })).toBe("Maybank");
    expect(bankShort({ bankName: null, bankAccountNumber: null })).toBe("");
  });
  it("says when they deliver and how we pay", () => {
    expect(deliversText(s)).toBe("1 day after ordering");
    expect(deliversText({ leadTimeDays: 2, deliveryDays: ["friday", "Mon", ""] })).toBe("Mon, Fri");
    expect(wePayText({ paymentTerms: "30 days", depositPercent: null, depositTermsDays: null })).toBe("30 days");
    expect(wePayText({ paymentTerms: "", depositPercent: 50, depositTermsDays: 21 })).toBe("50% deposit, the rest in 21 days");
  });
  it("finds a supplier by name, phone as people type it, or what they sell", () => {
    expect(["dairy", "0120000", "fresh milk", ""].every((q) => matchesSupplier(s, q))).toBe(true);
    expect(matchesSupplier(s, "beans")).toBe(false);
  });
});
