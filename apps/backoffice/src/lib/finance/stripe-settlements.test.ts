import { describe, expect, it } from "vitest";
import { extractFeeSnapshot } from "./stripe-fee-sync";
import {
  classifyPaymentRail,
  mytPeriodBounds,
  orderInMytPeriod,
  orderNetRm,
  paidAmountForStore,
  parsePeriodQuery,
  resolvePeriodPreset,
  senToRm,
  settlementAppliesToPeriod,
  summariseOutlet,
  toOrderSettlementRow,
  validateRecordSettlement,
  type OrderSettlementRow,
  type PaidSettlementInput,
} from "./stripe-settlements";

describe("MYT period grouping", () => {
  it("keeps a 23:30 MYT order on that MYT day, not the UTC day", () => {
    // 15:30Z = 23:30 MYT on 1 Dec
    expect(orderInMytPeriod("2026-12-01T15:30:00.000Z", "2026-12-01", "2026-12-01")).toBe(true);
    expect(orderInMytPeriod("2026-12-01T15:30:00.000Z", "2026-12-02", "2026-12-02")).toBe(false);
  });

  it("rolls 16:30Z onto the next MYT day", () => {
    expect(orderInMytPeriod("2026-11-30T16:30:00.000Z", "2026-12-01", "2026-12-01")).toBe(true);
    expect(orderInMytPeriod("2026-11-30T16:30:00.000Z", "2026-11-01", "2026-11-30")).toBe(false);
  });

  it("bounds a MYT day at UTC+8 midnight", () => {
    const { start, end } = mytPeriodBounds("2026-12-01", "2026-12-01");
    expect(start.toISOString()).toBe("2026-11-30T16:00:00.000Z");
    expect(end.toISOString()).toBe("2026-12-01T15:59:59.999Z");
  });

  it("resolves This Month / Last Month / Nov–Dec 2026 in MYT", () => {
    const now = new Date("2026-12-20T04:00:00.000Z"); // 12:00 MYT 20 Dec
    expect(resolvePeriodPreset("thisMonth", now)).toEqual({ from: "2026-12-01", to: "2026-12-20" });
    expect(resolvePeriodPreset("lastMonth", now)).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(resolvePeriodPreset("novDec2026", now)).toEqual({ from: "2026-11-01", to: "2026-12-31" });
  });

  it("rejects inverted or non-YMD query dates", () => {
    expect(parsePeriodQuery("2026-12-31", "2026-12-01").ok).toBe(false);
    expect(parsePeriodQuery("Dec 1", "2026-12-02").ok).toBe(false);
    expect(parsePeriodQuery("2026-12-01", "2026-12-31")).toEqual({
      ok: true,
      period: { from: "2026-12-01", to: "2026-12-31" },
    });
  });
});

describe("fee and refund calculation", () => {
  it("converts sen to RM and nets gross − fee − refund", () => {
    expect(senToRm(445)).toBe(4.45);
    expect(orderNetRm(100, 2.5, 10)).toBe(87.5);
    expect(orderNetRm(100, null, 0)).toBe(100);
  });

  it("uses cached Stripe fee/refund when present and leaves fee null when unsynced", () => {
    const synced = toOrderSettlementRow({
      orderId: "o1",
      orderNumber: "C-1",
      storeId: "tamarind",
      createdAt: "2026-12-01T02:00:00.000Z",
      paymentMethod: "fpx",
      grossSen: 10000,
      feeCache: { stripeFeeRm: 1.5, stripeNetRm: 98.5, refundedRm: 0, paymentMethodType: "fpx" },
    });
    expect(synced.grossRm).toBe(100);
    expect(synced.stripeFeeRm).toBe(1.5);
    expect(synced.netRm).toBe(98.5);
    expect(synced.feesSynced).toBe(true);

    const unsynced = toOrderSettlementRow({
      orderId: "o2",
      orderNumber: "C-2",
      storeId: "tamarind",
      createdAt: "2026-12-01T02:00:00.000Z",
      paymentMethod: "card",
      grossSen: 5000,
      feeCache: null,
    });
    expect(unsynced.stripeFeeRm).toBeNull();
    expect(unsynced.netRm).toBe(50);
    expect(unsynced.feesSynced).toBe(false);
  });

  it("reads Stripe sen fee/net/refund into RM", () => {
    expect(extractFeeSnapshot({ amount: 445, fee: 20, net: 425, amount_refunded: 0 })).toEqual({
      stripeFeeRm: 0.2,
      stripeNetRm: 4.25,
      refundedRm: 0,
    });
  });

  it("splits FPX vs card/wallet rails", () => {
    expect(classifyPaymentRail("fpx")).toBe("fpx");
    expect(classifyPaymentRail("apple_pay")).toBe("card_wallet");
    expect(classifyPaymentRail("wallet", "grabpay")).toBe("card_wallet");
  });
});

describe("remaining balance after recorded settlements", () => {
  const orders: OrderSettlementRow[] = [
    toOrderSettlementRow({
      orderId: "a",
      orderNumber: "C-A",
      storeId: "tamarind",
      createdAt: "2026-11-10T02:00:00.000Z",
      paymentMethod: "fpx",
      grossSen: 10000,
      feeCache: { stripeFeeRm: 2, stripeNetRm: 98, refundedRm: 0, paymentMethodType: "fpx" },
    }),
    toOrderSettlementRow({
      orderId: "b",
      orderNumber: "C-B",
      storeId: "tamarind",
      createdAt: "2026-11-20T02:00:00.000Z",
      paymentMethod: "card",
      grossSen: 5000,
      feeCache: { stripeFeeRm: 1.5, stripeNetRm: 48.5, refundedRm: 10, paymentMethodType: "card" },
    }),
  ];

  const novPaid: PaidSettlementInput = {
    id: "s1",
    storeId: "tamarind",
    periodStart: "2026-10-31T16:00:00.000Z",
    periodEnd: "2026-11-30T15:59:59.999Z",
    netAmountRm: 50,
    status: "PAID",
  };

  it("counts a contained PAID transfer and ignores VOID", () => {
    expect(settlementAppliesToPeriod(novPaid, "2026-11-01", "2026-11-30")).toBe(true);
    expect(settlementAppliesToPeriod({ ...novPaid, status: "VOID" }, "2026-11-01", "2026-11-30")).toBe(false);
    expect(paidAmountForStore([novPaid], "tamarind", "2026-11-01", "2026-11-30")).toBe(50);
  });

  it("reduces remaining after a partial payment and zeros it after a full payment", () => {
    const partial = summariseOutlet({
      storeId: "tamarind",
      orders,
      settlements: [novPaid],
      from: "2026-11-01",
      to: "2026-11-30",
    });
    // 98 + (50 − 1.5 − 10) = 136.5 net; 50 paid → 86.5 remaining
    expect(partial.netOwedRm).toBe(136.5);
    expect(partial.alreadyPaidRm).toBe(50);
    expect(partial.remainingRm).toBe(86.5);
    expect(partial.feeBreakdown.fpxFeeRm).toBe(2);
    expect(partial.feeBreakdown.cardWalletFeeRm).toBe(1.5);

    const full = summariseOutlet({
      storeId: "tamarind",
      orders,
      settlements: [{ ...novPaid, netAmountRm: 136.5 }],
      from: "2026-11-01",
      to: "2026-11-30",
    });
    expect(full.remainingRm).toBe(0);
  });

  it("does not apply a November payment to a December-only window", () => {
    expect(paidAmountForStore([novPaid], "tamarind", "2026-12-01", "2026-12-31")).toBe(0);
  });

  it("treats Shah Alam as HQ-retained with zero remaining", () => {
    const hq = summariseOutlet({
      storeId: "shah-alam",
      orders: [
        toOrderSettlementRow({
          orderId: "h",
          orderNumber: "C-H",
          storeId: "shah-alam",
          createdAt: "2026-12-02T02:00:00.000Z",
          paymentMethod: "fpx",
          grossSen: 2000,
          feeCache: { stripeFeeRm: 0.5, stripeNetRm: 19.5, refundedRm: 0, paymentMethodType: "fpx" },
        }),
      ],
      settlements: [],
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(hq.alreadyPaidRm).toBe(19.5);
    expect(hq.remainingRm).toBe(0);
    expect(hq.entity.isHqPayoutAccount).toBe(true);
  });
});

describe("API validation", () => {
  it("rejects Shah Alam transfers, unknown outlets, and non-positive amounts", () => {
    expect(validateRecordSettlement({
      storeId: "shah-alam",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      netAmountRm: 10,
    }).ok).toBe(false);
    expect(validateRecordSettlement({
      storeId: "nilai",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      netAmountRm: 10,
    }).ok).toBe(false);
    expect(validateRecordSettlement({
      storeId: "conezion",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      netAmountRm: 0,
    }).ok).toBe(false);
  });

  it("accepts a Tamarind transfer with MYT period dates", () => {
    const result = validateRecordSettlement({
      storeId: "tamarind",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      netAmountRm: 86.5,
      bankReference: "MBB123",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.netAmountRm).toBe(86.5);
  });
});
