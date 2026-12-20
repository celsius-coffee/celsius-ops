// Per-outlet Stripe settlement math. Pure — no DB/Stripe imports — so MYT
// period grouping, fee/refund nets, and remaining-balance after recorded
// transfers can be unit-tested without hitting production.

import { mytDayEnd, mytDayStart, mytYmd, todayMyt } from "@/lib/inventory/myt-date";

export const STRIPE_STORE_IDS = ["shah-alam", "tamarind", "conezion"] as const;
export type StripeStoreId = (typeof STRIPE_STORE_IDS)[number];

export const SETTLED_ORDER_STATUSES = ["paid", "preparing", "ready", "completed"] as const;

export type StripeOutletEntityInfo = {
  storeId: StripeStoreId;
  outletCode: string;
  displayName: string;
  legalName: string;
  registrationNo: string;
  maybankAccount: string;
  isHqPayoutAccount: boolean;
};

/** Canonical legal entities. DB seed mirrors this; code is the fallback if the table is empty. */
export const STRIPE_OUTLET_ENTITIES: Record<StripeStoreId, StripeOutletEntityInfo> = {
  "shah-alam": {
    storeId: "shah-alam",
    outletCode: "CC002",
    displayName: "Shah Alam",
    legalName: "CELSIUS COFFEE SDN. BHD.",
    registrationNo: "202101024485 (1424785-A)",
    maybankAccount: "562263574384",
    isHqPayoutAccount: true,
  },
  tamarind: {
    storeId: "tamarind",
    outletCode: "CC003",
    displayName: "Tamarind",
    legalName: "CELSIUS COFFEE TAMARIND SDN. BHD.",
    registrationNo: "202501036872 (1638282-K)",
    maybankAccount: "562263659345",
    isHqPayoutAccount: false,
  },
  conezion: {
    storeId: "conezion",
    outletCode: "CC001",
    displayName: "Conezion (Putrajaya)",
    legalName: "CELSIUS COFFEE CONEZION SDN. BHD.",
    registrationNo: "202501044958 (1646366-U)",
    maybankAccount: "562263662644",
    isHqPayoutAccount: false,
  },
};

export type PeriodPreset = "thisMonth" | "lastMonth" | "novDec2026" | "allUnsettled" | "custom";

export type MytPeriod = { from: string; to: string };

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isYmd(value: string | null | undefined): value is string {
  return !!value && YMD_RE.test(value);
}

export function isStripeStoreId(value: string | null | undefined): value is StripeStoreId {
  return !!value && (STRIPE_STORE_IDS as readonly string[]).includes(value);
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** orders.total and Stripe amounts are sen (integer). */
export function senToRm(sen: number): number {
  return round2(Number(sen) / 100);
}

export function formatMaybankAccount(account: string): string {
  const digits = account.replace(/\D/g, "");
  if (digits.length === 12) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8)}`;
  }
  return account;
}

export function digitsOnlyAccount(account: string): string {
  return account.replace(/\D/g, "");
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function lastDayOfMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** First/last calendar day of a MYT month. `month1` is 1–12. */
export function mytMonthRange(year: number, month1: number): MytPeriod {
  return {
    from: `${year}-${pad2(month1)}-01`,
    to: `${year}-${pad2(month1)}-${pad2(lastDayOfMonth(year, month1))}`,
  };
}

export function mytPeriodBounds(from: string, to: string): { start: Date; end: Date } {
  return { start: mytDayStart(from), end: mytDayEnd(to) };
}

export function resolvePeriodPreset(
  preset: PeriodPreset,
  now: Date = new Date(),
  custom?: { from?: string | null; to?: string | null },
  unsettledFrom?: string | null,
): MytPeriod {
  const today = todayMyt(now);
  const [y, m] = today.split("-").map(Number);
  switch (preset) {
    case "thisMonth":
      return { from: `${y}-${pad2(m)}-01`, to: today };
    case "lastMonth": {
      const prev = m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
      return mytMonthRange(prev.year, prev.month);
    }
    case "novDec2026":
      return { from: "2026-11-01", to: "2026-12-31" };
    case "allUnsettled":
      return { from: unsettledFrom && isYmd(unsettledFrom) ? unsettledFrom : "2026-04-01", to: today };
    case "custom": {
      const from = isYmd(custom?.from) ? custom!.from! : today;
      const to = isYmd(custom?.to) ? custom!.to! : from;
      return from <= to ? { from, to } : { from: to, to: from };
    }
  }
}

export function parsePeriodQuery(
  from: string | null,
  to: string | null,
  now: Date = new Date(),
): { ok: true; period: MytPeriod } | { ok: false; error: string } {
  if (!from && !to) {
    return { ok: true, period: resolvePeriodPreset("thisMonth", now) };
  }
  if (!isYmd(from) || !isYmd(to)) {
    return { ok: false, error: "from and to must be YYYY-MM-DD (MYT calendar dates)" };
  }
  if (from > to) {
    return { ok: false, error: "from must be on or before to" };
  }
  return { ok: true, period: { from, to } };
}

export type FeeBreakdown = {
  fpxFeeRm: number;
  cardWalletFeeRm: number;
  otherFeeRm: number;
};

export type OrderSettlementInput = {
  orderId: string;
  orderNumber: string;
  storeId: string;
  createdAt: string;
  paymentMethod: string | null;
  grossSen: number;
  feeCache: {
    stripeFeeRm: number;
    stripeNetRm: number;
    refundedRm: number;
    paymentMethodType: string | null;
  } | null;
};

export type OrderSettlementRow = {
  orderId: string;
  orderNumber: string;
  storeId: string;
  createdAt: string;
  mytDate: string;
  paymentMethod: string | null;
  paymentMethodType: string | null;
  grossRm: number;
  stripeFeeRm: number | null;
  refundsRm: number;
  netRm: number;
  feesSynced: boolean;
};

export function classifyPaymentRail(method: string | null | undefined, stripeType?: string | null): "fpx" | "card_wallet" | "other" {
  const raw = `${method ?? ""} ${stripeType ?? ""}`.toLowerCase();
  if (raw.includes("fpx")) return "fpx";
  if (
    raw.includes("card") ||
    raw.includes("wallet") ||
    raw.includes("apple") ||
    raw.includes("google") ||
    raw.includes("grab") ||
    raw.includes("shopee") ||
    raw.includes("link")
  ) {
    return "card_wallet";
  }
  return "other";
}

export function orderNetRm(grossRm: number, feeRm: number | null, refundsRm: number): number {
  return round2(grossRm - (feeRm ?? 0) - refundsRm);
}

export function toOrderSettlementRow(order: OrderSettlementInput): OrderSettlementRow {
  const grossRm = senToRm(order.grossSen);
  const feesSynced = order.feeCache != null;
  const stripeFeeRm = feesSynced ? round2(order.feeCache!.stripeFeeRm) : null;
  const refundsRm = feesSynced ? round2(order.feeCache!.refundedRm) : 0;
  return {
    orderId: order.orderId,
    orderNumber: order.orderNumber,
    storeId: order.storeId,
    createdAt: order.createdAt,
    mytDate: mytYmd(new Date(order.createdAt)),
    paymentMethod: order.paymentMethod,
    paymentMethodType: order.feeCache?.paymentMethodType ?? null,
    grossRm,
    stripeFeeRm,
    refundsRm,
    netRm: orderNetRm(grossRm, stripeFeeRm, refundsRm),
    feesSynced,
  };
}

export function orderInMytPeriod(createdAt: string, from: string, to: string): boolean {
  const ymd = mytYmd(new Date(createdAt));
  return ymd >= from && ymd <= to;
}

export type PaidSettlementInput = {
  id: string;
  storeId: string;
  periodStart: string; // ISO
  periodEnd: string;
  netAmountRm: number;
  status: string;
};

/** A PAID transfer counts toward a selected window when its MYT period sits inside that window. */
export function settlementAppliesToPeriod(
  settlement: PaidSettlementInput,
  from: string,
  to: string,
): boolean {
  if (settlement.status !== "PAID") return false;
  const start = mytYmd(new Date(settlement.periodStart));
  const end = mytYmd(new Date(settlement.periodEnd));
  return start >= from && end <= to;
}

export function paidAmountForStore(
  settlements: PaidSettlementInput[],
  storeId: string,
  from: string,
  to: string,
): number {
  return round2(
    settlements
      .filter((s) => s.storeId === storeId && settlementAppliesToPeriod(s, from, to))
      .reduce((sum, s) => sum + s.netAmountRm, 0),
  );
}

export type OutletSettlementSummary = {
  storeId: StripeStoreId;
  entity: StripeOutletEntityInfo;
  orderCount: number;
  unsyncedCount: number;
  grossRm: number;
  stripeFeesRm: number | null;
  refundsRm: number;
  netOwedRm: number;
  alreadyPaidRm: number;
  remainingRm: number;
  feesSynced: boolean;
  feeBreakdown: FeeBreakdown;
  hqNote: string;
};

export function summariseOutlet(args: {
  storeId: StripeStoreId;
  entity?: StripeOutletEntityInfo;
  orders: OrderSettlementRow[];
  settlements: PaidSettlementInput[];
  from: string;
  to: string;
}): OutletSettlementSummary {
  const entity = args.entity ?? STRIPE_OUTLET_ENTITIES[args.storeId];
  const rows = args.orders.filter((o) => o.storeId === args.storeId);
  const unsyncedCount = rows.filter((o) => !o.feesSynced).length;
  const feesSynced = rows.length === 0 || unsyncedCount === 0;
  const grossRm = round2(rows.reduce((s, o) => s + o.grossRm, 0));
  const refundsRm = round2(rows.reduce((s, o) => s + o.refundsRm, 0));
  const feeBreakdown: FeeBreakdown = { fpxFeeRm: 0, cardWalletFeeRm: 0, otherFeeRm: 0 };
  let feeSum = 0;
  for (const o of rows) {
    if (o.stripeFeeRm == null) continue;
    feeSum += o.stripeFeeRm;
    const rail = classifyPaymentRail(o.paymentMethod, o.paymentMethodType);
    if (rail === "fpx") feeBreakdown.fpxFeeRm += o.stripeFeeRm;
    else if (rail === "card_wallet") feeBreakdown.cardWalletFeeRm += o.stripeFeeRm;
    else feeBreakdown.otherFeeRm += o.stripeFeeRm;
  }
  feeBreakdown.fpxFeeRm = round2(feeBreakdown.fpxFeeRm);
  feeBreakdown.cardWalletFeeRm = round2(feeBreakdown.cardWalletFeeRm);
  feeBreakdown.otherFeeRm = round2(feeBreakdown.otherFeeRm);

  const stripeFeesRm = feesSynced ? round2(feeSum) : unsyncedCount === rows.length ? null : round2(feeSum);
  const netOwedRm = round2(rows.reduce((s, o) => s + o.netRm, 0));
  const alreadyPaidRm = entity.isHqPayoutAccount
    ? netOwedRm
    : paidAmountForStore(args.settlements, args.storeId, args.from, args.to);
  const remainingRm = entity.isHqPayoutAccount ? 0 : round2(netOwedRm - alreadyPaidRm);

  return {
    storeId: args.storeId,
    entity,
    orderCount: rows.length,
    unsyncedCount,
    grossRm,
    stripeFeesRm,
    refundsRm,
    netOwedRm,
    alreadyPaidRm,
    remainingRm,
    feesSynced,
    feeBreakdown,
    hqNote: entity.isHqPayoutAccount
      ? "HQ payout account — Stripe already settles here. No intercompany transfer."
      : "Intercompany transfer owed by Celsius Coffee Sdn. Bhd. to this outlet.",
  };
}

export type RecordSettlementInput = {
  storeId: string;
  periodStart: string;
  periodEnd: string;
  netAmountRm: number;
  bankReference?: string | null;
  paidToAccount?: string | null;
  notes?: string | null;
  paidAt?: string | null;
};

export function validateRecordSettlement(
  input: RecordSettlementInput,
): { ok: true; value: RecordSettlementInput & { storeId: StripeStoreId } } | { ok: false; error: string } {
  if (!isStripeStoreId(input.storeId)) {
    return { ok: false, error: "storeId must be tamarind or conezion" };
  }
  if (input.storeId === "shah-alam") {
    return { ok: false, error: "Shah Alam is the HQ payout account — record transfers only to Tamarind or Conezion" };
  }
  if (!isYmd(input.periodStart) || !isYmd(input.periodEnd)) {
    return { ok: false, error: "periodStart and periodEnd must be YYYY-MM-DD" };
  }
  if (input.periodStart > input.periodEnd) {
    return { ok: false, error: "periodStart must be on or before periodEnd" };
  }
  if (!Number.isFinite(input.netAmountRm) || input.netAmountRm <= 0) {
    return { ok: false, error: "netAmountRm must be a positive RM amount" };
  }
  if (round2(input.netAmountRm) !== input.netAmountRm && Math.abs(round2(input.netAmountRm) - input.netAmountRm) > 0.001) {
    return { ok: false, error: "netAmountRm must have at most 2 decimal places" };
  }
  return { ok: true, value: { ...input, storeId: input.storeId, netAmountRm: round2(input.netAmountRm) } };
}

export function csvEscape(value: string | number | null | undefined): string {
  const s = String(value ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ordersToCsv(rows: OrderSettlementRow[]): string {
  const headers = [
    "MYT date",
    "Order",
    "Outlet",
    "Payment method",
    "Stripe type",
    "Gross RM",
    "Stripe fee RM",
    "Refunds RM",
    "Net RM",
    "Fees synced",
  ];
  const lines = rows.map((r) =>
    [
      r.mytDate,
      r.orderNumber,
      r.storeId,
      r.paymentMethod ?? "",
      r.paymentMethodType ?? "",
      r.grossRm.toFixed(2),
      r.stripeFeeRm == null ? "" : r.stripeFeeRm.toFixed(2),
      r.refundsRm.toFixed(2),
      r.netRm.toFixed(2),
      r.feesSynced ? "yes" : "no",
    ].map(csvEscape).join(","),
  );
  return [headers.join(","), ...lines].join("\r\n");
}

export function summariesToCsv(rows: OutletSettlementSummary[], from: string, to: string): string {
  const headers = [
    "Period from",
    "Period to",
    "Outlet",
    "Legal entity",
    "Maybank account",
    "Orders",
    "Gross RM",
    "Stripe fees RM",
    "Refunds RM",
    "Net owed RM",
    "Already paid RM",
    "Remaining RM",
    "HQ payout account",
  ];
  const lines = rows.map((r) =>
    [
      from,
      to,
      r.entity.displayName,
      r.entity.legalName,
      formatMaybankAccount(r.entity.maybankAccount),
      r.orderCount,
      r.grossRm.toFixed(2),
      r.stripeFeesRm == null ? "" : r.stripeFeesRm.toFixed(2),
      r.refundsRm.toFixed(2),
      r.netOwedRm.toFixed(2),
      r.alreadyPaidRm.toFixed(2),
      r.remainingRm.toFixed(2),
      r.entity.isHqPayoutAccount ? "yes" : "no",
    ].map(csvEscape).join(","),
  );
  return [headers.join(","), ...lines].join("\r\n");
}

export function isMissingRelationError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /does not exist|P2021|42P01/i.test(msg);
}
