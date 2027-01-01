import { describe, expect, it } from "vitest";
import { m2uBank, m2uCsv, m2uName, m2uProblems, m2uReference, type M2uFile } from "./m2u-biz-file";
import { chosenPayments, feedProblem, paymentKey, quotesNumber, selectPayments, type Debit, type OtherBill, type PayBill } from "./supplier-payments";

const supplier = { id: "s1", name: "JS Breadserie", bankName: "MAYBANK BERHAD", accountNumber: "5120 0000 0001", accountName: "JS Breadserie Enterprise", registrationNumber: "202203208254", hold: null };
const bill = (o: Partial<PayBill> = {}): PayBill => ({
  id: "b1", number: "SO-00928", status: "PENDING", amount: 250.5, amountPaid: 0, depositAmount: null, issueDate: "2026-12-28", dueDate: "2026-12-30",
  fileCount: 1, unverified: false, hold: null, company: "CELSIUS COFFEE SDN. BHD.", outlet: "Celsius Coffee Shah Alam", supplier, ...o,
});
const pick = (bills: PayBill[], others: OtherBill[] = [], debits: Debit[] = []) => selectPayments(bills, others, debits, "2027-01-02");
const why = (o: Partial<PayBill>, others: OtherBill[] = [], debits: Debit[] = []) => pick([bill(o)], others, debits).held[0]?.reason ?? null;
const debit = (o: Partial<Debit>): Debit => ({ date: "2026-12-30", amount: 250.5, description: "", billId: null, ...o });

describe("bank file", () => {
  const file: M2uFile = { payDate: "2027-01-02", reference: "SUP02012701", description: "Supplier payments", payments: pick([bill()]).ready.map((r) => r.payment) };

  it("is the template's layout, nine columns on every row", () => {
    const text = m2uCsv(file);
    const lines = text.split("\r\n");
    expect(lines.slice(0, 9)).toEqual([
      ",,,,,,,,",
      "Employer Info :,,,,,,,,",
      "Crediting Date (eg. dd/MM/yyyy),02/01/2027,,Please save this template to .csv (comma delimited) file before uploading the file via M2U Biz,,,,,",
      "Payment Reference,SUP02012701,,,,,,,",
      "Payment Description,Supplier payments,,,,,,,",
      "Bulk Payment Type,Other Bulk Payment,,,,,,,",
      ",,,,,,,,",
      "Beneficiary Name,Beneficiary Bank,Beneficiary Account No,ID Type,ID Number,Payment Amount,Payment Reference,Payment Description,",
      "JS BREADSERIE ENTERPRISE,MAYBANK,512000000001,BRN,202203208254,250.50,SO00928,Celsius Coffee Shah Alam,",
    ]);
    expect(lines.slice(9)).toEqual([""]);
    expect(m2uProblems(file, "2027-01-02")).toEqual([]);
  });

  it("refuses what the template refuses", () => {
    const p = file.payments[0];
    const bad = (o: object, f: Partial<M2uFile> = {}) => m2uProblems({ ...file, payments: [{ ...p, ...o }], ...f }, "2027-01-02").length;
    expect(bad({ registrationNumber: null })).toBe(1);
    expect(bad({ account: "51200000001" })).toBe(1);
    expect(bad({ cents: 99 })).toBe(1);
    expect(bad({ name: "A & B" })).toBe(1);
    expect(bad({ cents: 25_000_001 })).toBe(1);
    expect(bad({}, { payDate: "2027-01-01" })).toBe(1);
    expect(bad({}, { payDate: "2027-04-03" })).toBe(1);
    expect(bad({}, { payments: Array(101).fill(p) })).toBe(1);
  });

  it("writes names, banks and references the bank's way", () => {
    expect(m2uName("Jiju's Cakes & Co. (M) Sdn. Bhd.")).toBe("JIJUS CAKES AND CO M SDN BHD");
    expect(["UNITED OVERSEAS BANK BERHAD", "AmBANK BERHAD", "BANK ISLAM MALAYSIA", "OCBC BANK(MALAYSIA) BHD", "HSBC BANK MALAYSIA BERHAD", "Bank of Mars"].map(m2uBank))
      .toEqual(["UOB", "AMBANK", "BANK ISLAM", "OCBC", "HSBC", null]);
    expect(m2uReference("1-17806")).toBe("117806");
    expect(m2uReference("365IN2610-0014")).toBe("365IN26100014");
    expect(m2uReference("000000010082730")).toBe("10082730");
    expect(m2uReference("26-1444, 26-1445")).toBe("261444 261445");
    expect(m2uReference("INV-2026-000000-0000-0055")).toBeNull();
  });
});

describe("what goes in the file", () => {
  it("takes due bills, earliest first, and leaves started and later ones out", () => {
    const r = pick([bill({ id: "a", dueDate: "2027-01-02", number: "SO-00930" }), bill(), bill({ id: "c", status: "INITIATED" }), bill({ id: "d", dueDate: "2027-01-03", number: "SO-1" })]);
    expect(r.ready.map((x) => x.billId)).toEqual(["b1", "a"]);
    expect(r.held).toEqual([]);
    expect(r.totalCents).toBe(50100);
  });

  it("pays a deposit first, then only the balance", () => {
    expect(pick([bill({ depositAmount: 50, dueDate: null })]).ready[0].payment.cents).toBe(5000);
    expect(pick([bill({ depositAmount: 50, amountPaid: 50, status: "DEPOSIT_PAID" })]).ready[0].payment.cents).toBe(20050);
  });

  it("says why a bill waits", () => {
    expect(why({ number: "GRNI-CC001-0071" })).toMatch(/invoice number/);
    expect(why({ fileCount: 0 })).toMatch(/file/);
    expect(why({ dueDate: null })).toMatch(/due date/);
    expect(why({ unverified: true })).toMatch(/not checked/);
    expect(why({ hold: "credit due" })).toBe("On hold: credit due");
    expect(why({ company: null })).toMatch(/no company/);
    expect(why({ supplier: null })).toMatch(/supplier/);
    expect(why({ supplier: { ...supplier, hold: "bank mismatch" } })).toMatch(/bank mismatch/);
    expect(why({ supplier: { ...supplier, registrationNumber: null } })).toMatch(/registration number/);
    expect(why({ supplier: { ...supplier, accountNumber: "12345678901" } })).toMatch(/12 digits/);
    expect(why({ supplier: { ...supplier, bankName: null } })).toMatch(/no bank/);
    expect(why({ supplier: { ...supplier, bankName: "CIMB BANK", registrationNumber: null } })).toBeNull();
  });

  it("holds a number that is on two bills, written differently", () => {
    expect(why({}, [{ id: "x", supplierId: "s1", number: "SO 00928", status: "PAID" }])).toMatch(/another bill/);
    expect(why({}, [{ id: "x", supplierId: "other", number: "SO-00928", status: "PAID" }])).toBeNull();
    const two = [bill(), bill({ id: "b2", number: "SO 00928" })];
    expect(pick(two, two.map((b) => ({ id: b.id, supplierId: "s1", number: b.number, status: b.status }))).ready).toEqual([]);
  });

  it("holds what the bank already shows as sent", () => {
    expect(why({}, [], [debit({ description: "SHAH ALAM JS BREADSERIE * SO 00928" })])).toMatch(/already sent/);
    expect(why({}, [], [debit({ billId: "b1" })])).toMatch(/already sent/);
    expect(why({}, [], [debit({ amount: 900, description: "JS BREADSERIE * 928 929 930" })])).toMatch(/already sent/);
    expect(why({ amountPaid: 50, status: "PARTIALLY_PAID" }, [], [debit({ amount: 50, description: "JS BREADSERIE SO00928" })])).toBeNull();
    expect(why({}, [], [debit({ description: "JS BREADSERIE * bread" })])).toMatch(/fits no other bill/);
    // same supplier, same amount, but the bank names another of their bills
    expect(why({}, [{ id: "x", supplierId: "s1", number: "SO-00920", status: "PAID" }], [debit({ description: "JS BREADSERIE * SO 00920" })])).toBeNull();
    // ...twice: the second may have been this bill
    expect(why({}, [{ id: "x", supplierId: "s1", number: "SO-00920", status: "PAID" }], [debit({ description: "JS BREADSERIE * SO 00920" }), debit({ description: "JS BREADSERIE * SO 00920" })])).toMatch(/fits no other bill/);
  });

  it("reads numbers the way the bank writes them", () => {
    expect(quotesNumber("117707", "TAMARIND TMM RESOURCES * 1-17707")).toBe(true);
    expect(quotesNumber("00000001008022713", "GCR 00000001008022")).toBe(true);
    expect(quotesNumber("IVCT00015930", "MILK MOKA * 15930")).toBe(true);
    expect(quotesNumber("261444", "BLANCOZ 26 1444")).toBe(true);
    expect(quotesNumber("1273", "NYC TREATS * 1271")).toBe(false);
  });

  it("stops at 100 payments and leaves the rest for the next file", () => {
    const r = pick(Array.from({ length: 103 }, (_, i) => bill({ id: `b${i}`, number: `SO-${10000 + i}` })));
    expect([r.ready.length, r.later.length]).toEqual([100, 3]);
  });

  it("takes only the ticked bills, as they were shown", () => {
    const { ready } = pick([bill(), bill({ id: "b2", number: "SO-00930" })]);
    const keys = ready.map(paymentKey);
    expect(chosenPayments(ready, [keys[1]])?.map((r) => r.billId)).toEqual(["b2"]);
    expect(chosenPayments(ready, keys)?.length).toBe(2);
    expect(chosenPayments(ready, [])).toBeNull();
    expect(chosenPayments(ready, [keys[0], "b9:100:MAYBANK:1"])).toBeNull(); // no longer payable
    expect(chosenPayments(ready, [keys[0].replace("25050", "99")])).toBeNull(); // amount changed since
  });

  it("does not trust an old bank feed", () => {
    expect(feedProblem("2026-12-31", "2027-01-02")).toBeNull();
    expect(feedProblem("2026-12-29", "2027-01-02")).toMatch(/2026-12-29/);
    expect(feedProblem(null, "2027-01-02")).toMatch(/no bank feed/);
  });
});
