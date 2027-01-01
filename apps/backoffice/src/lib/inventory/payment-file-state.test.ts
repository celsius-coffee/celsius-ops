import { describe, expect, it } from "vitest";
import { billStates, expectedBy, returnedDebits, type BankLine, type FileBill } from "./payment-file-state";

const CO = "CELSIUS COFFEE SDN. BHD.";
const bill = (o: Partial<FileBill> = {}): FileBill => ({ billId: "b1", number: "IV2604-00133", cents: 81600, company: CO, from: "2026-04-06", payDate: "2026-04-06", status: "INITIATED", ...o });
// Both lines as they stand in the bank feed, April 2026.
const out = (o: Partial<BankLine> = {}): BankLine => ({ id: "d1", date: "2026-04-06", amount: 816, description: "ELECTRONIC REMITTANCE - GIR INTER CHAIN FOOD SU IV2604-00133 CELSIUSCOFFEE", company: CO, billId: null, ...o });
const back = (o: Partial<BankLine> = {}): BankLine => ({ ...out(), id: "c1", date: "2026-04-07", description: "GIRO INWARD RETURN CREDIT M 2601096I851229 IV2604-00133 04INVALID ACC NO", ...o });
const state = (bills: FileBill[], debits: BankLine[], credits: BankLine[] = [], feedTo = "2026-04-07") =>
  [...billStates(bills, debits, credits, new Map([[CO, feedTo]])).values()].map((s) => s.state);

describe("what the bank feed says about a payment file", () => {
  it("finds the transfer by company, amount and invoice number", () => {
    expect(state([bill()], [out()])).toEqual(["found"]);
    expect(state([bill()], [out({ description: "INTER CHAIN FOOD * IV260400133" })])).toEqual(["found"]); // as written in our file
    expect(state([bill()], [out({ amount: 815 })])).toEqual(["waiting"]);
    expect(state([bill()], [out({ description: "INTER CHAIN FOOD IV2604-00134" })])).toEqual(["waiting"]);
    expect(state([bill()], [out({ company: "CELSIUS COFFEE TAMARIND SDN. BHD." })])).toEqual(["waiting"]);
    expect(state([bill()], [out({ date: "2026-04-05" })])).toEqual(["waiting"]); // left before the file
    expect(state([bill()], [out({ billId: "other" })])).toEqual(["waiting"]);
  });

  it("leaves it to a person when two transfers or two bills fit", () => {
    expect(state([bill()], [out(), out({ id: "d2" })])).toEqual(["unclear"]);
    expect(state([bill(), bill({ billId: "b2" })], [out()])).toEqual(["unclear", "unclear"]);
  });

  it("sees money that came back, before or after the bill was marked paid", () => {
    expect(state([bill()], [out()], [back()])).toEqual(["returned"]);
    expect(state([bill({ status: "PAID" })], [out({ billId: "b1" })], [back()])).toEqual(["returned"]);
    expect(state([bill({ status: "PAID" })], [out({ billId: "b1" })])).toEqual(["paid"]);
    expect(state([bill({ status: "PENDING" })], [out()], [back()])).toEqual(["unpaid"]);
    // put back to unpaid and in a new file the same day: the old transfer is not this one
    expect(state([bill()], [out({ billId: "b1" })], [back()])).toEqual(["waiting"]);
    // sent again after the return
    expect(state([bill()], [out({ billId: "b1" }), out({ id: "d2", date: "2026-04-09" })], [back()])).toEqual(["found"]);
  });

  it("does not take other money in as a return", () => {
    const n = (c: BankLine) => returnedDebits([out()], [c]).size;
    expect(n(back())).toBe(1);
    expect(n(back({ description: "INTER CHAIN FOOD IV2604-00133" }))).toBe(0);
    expect(n(back({ description: "GIRO INWARD RETURN CREDIT M 2601096I851229 310312018" }))).toBe(0);
    expect(n(back({ date: "2026-04-05" }))).toBe(0);
    expect(n(back({ amount: 10 }))).toBe(0);
  });

  it("says missing only when the feed is two working days past the payment date", () => {
    expect(expectedBy("2027-01-07")).toBe("2027-01-11"); // Thursday to Monday
    expect(state([bill({ payDate: "2027-01-07" })], [], [], "2027-01-10")).toEqual(["waiting"]);
    expect(state([bill({ payDate: "2027-01-07" })], [], [], "2027-01-11")).toEqual(["missing"]);
  });
});
