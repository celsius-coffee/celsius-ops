import { describe, it, expect } from "vitest";
import { findPayingDebits, narrationQuotesInvoice } from "./bank-paid-check";

const d = (s: string) => new Date(s + "T00:00:00Z");
const debit = (over: Partial<Parameters<typeof findPayingDebits>[1][number]>) => ({
  id: "x", txnDate: d("2026-12-24"), amount: 360, description: "", reference: null, account: "4384", apInvoiceId: null, ...over,
});

describe("bank-paid-check", () => {
  it("matches a narration quoting the full invoice number", () => {
    expect(narrationQuotesInvoice("365IN2612-0010", "Shah Alam 365EAT* 365IN2612-0010")).toBe(true);
    expect(narrationQuotesInvoice("365IN2612-0010", "Shah Alam 365EAT* 365IN2612-0102")).toBe(false);
    expect(narrationQuotesInvoice("26-1414", "Putrajaya BLANCOZ* 26-1414")).toBe(true);
    expect(narrationQuotesInvoice("INV-1255", "Putrajaya NYC TREATS RESOURCE* 1255, 1258")).toBe(true);
  });

  it("ignores GRNI placeholders and short numbers", () => {
    expect(narrationQuotesInvoice("GRNI-CC002-2890", "MILK & MOKA GRNI-CC002-2890")).toBe(false);
    expect(narrationQuotesInvoice("IV-12", "SUPPLIER 12")).toBe(false);
  });

  it("needs the same amount and a line not linked to another bill", () => {
    const inv = { id: "i1", invoiceNumber: "365IN2612-0010", amount: 360 };
    const out = findPayingDebits(inv, [
      debit({ id: "a", description: "365EAT* 365IN2612-0010" }),
      debit({ id: "b", description: "365EAT* 365IN2612-0010", amount: 370 }),
      debit({ id: "c", description: "365EAT* 365IN2612-0010", apInvoiceId: "other" }),
    ]);
    expect(out.map((x) => x.id)).toEqual(["a"]);
  });

  it("matches Maybank bulk refs with the punctuation stripped", () => {
    expect(narrationQuotesInvoice("IV-836948", "ARYZTA * IV836948")).toBe(true);
    expect(narrationQuotesInvoice("365IN2612-0010", "365EAT FOOD SDN BHD* 365IN26120010")).toBe(true);
    expect(narrationQuotesInvoice("26-1414", "BLANCOZ SDN BHD * 261414")).toBe(true);
  });
});
