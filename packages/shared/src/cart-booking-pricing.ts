/**
 * Locked coffee-cart / catering prices for the WhatsApp closing agent.
 *
 * Payment rule (Asia/Kuala_Lumpur calendar days):
 * - Event date >= 7 days away: RM 100 deposit now; full balance due 7 days before the event.
 * - Event date < 7 days away: full payment upfront (package total + RM 300 event charge).
 */

export const CART_DEPOSIT_RM = 100;
export const CART_MAX_DISCOUNT_RM = 100;
export const CART_MIN_PACKAGE_CUPS = 100;
export const CART_MIN_PACKAGE_NOTE = "Minimum package is 100 cups.";
export const CART_EVENT_CHARGE_RM = 300;
export const CART_BRANDING_ADDON_RM = 300;
export const CART_BRANDING_NOTE = "Custom cart and cup branding";
/** Charged on each cup made with oat milk, not on every cup in the booking. */
export const CART_OAT_MILK_RM_PER_CUP = 1;
export const CART_BALANCE_DUE_DAYS = 7;
export const CART_PAYMENT_TERMS =
  "Full payment due 1 week before event; events within 7 days require full payment upfront";
export const CART_MYT_TZ = "Asia/Kuala_Lumpur";

export type CartCupSize = "7oz" | "13oz";
export type CartPaymentMode = "deposit" | "full_payment";
export type CartCheckoutKind = CartPaymentMode | "balance";

export interface CartQuote {
  cupSize: CartCupSize;
  cups: number;
  requestedCups: number;
  minimumPackageApplied: boolean;
  perCupRm: number;
  drinksRm: number;
  eventChargeRm: number;
  brandingRm: number;
  oatMilkCups: number;
  oatMilkRm: number;
  totalRm: number;
  depositRm: number;
}

export interface CartPaymentPlan {
  mode: CartPaymentMode;
  eventDateMyt: string;
  daysUntilEvent: number;
  quote: CartQuote;
  listedTotalRm: number;
  discountRm: number;
  totalRm: number;
  amountDueNowRm: number;
  remainingBalanceRm: number;
  unitAmountSen: number;
  depositRm: number;
  paymentTerms: string;
}

export interface CartBookingDetails {
  customerName?: string | null;
  eventDate?: string | null;
  eventTime?: string | null;
  location?: string | null;
  cupSize?: string | null;
  cups?: number | null;
  packageNotes?: string | null;
  discountRm?: number | null;
  branding?: boolean | null;
  /** Cups the customer asked for, before the 100-cup minimum package. */
  requestedCups?: number | null;
}

export function sevenOzRate(cups: number): number {
  if (cups >= 300) return 5.9;
  if (cups >= 200) return 6.9;
  return 7.9;
}

export function thirteenOzRate(cups: number): number {
  if (cups >= 300) return 8.9;
  if (cups >= 200) return 9.9;
  return 10.9;
}

/**
 * Staffing band for hours and baristas (100 / 200 / 300).
 * This does not set the billed cup count. 150 and 250 stay at those quantities,
 * and 400 or 500 stay on the 300-cup rate and staffing band but are invoiced
 * at the actual number of cups.
 */
export function recommendCartPackageCups(estimated: number): 100 | 200 | 300 {
  const qty = Math.max(1, Math.round(estimated));
  if (qty > 200) return 300;
  if (qty > 100) return 200;
  return 100;
}

/** Billed cups: minimum package is 100, otherwise the customer's exact count. */
export function resolveCartQuoteCups(estimated: number): number {
  const qty = Math.round(Number(estimated));
  if (!Number.isFinite(qty) || qty < 1) return CART_MIN_PACKAGE_CUPS;
  return qty < CART_MIN_PACKAGE_CUPS ? CART_MIN_PACKAGE_CUPS : qty;
}

export function cartPackageDuration(cups: number): string {
  const tier = recommendCartPackageCups(cups);
  if (tier === 300) return "4 hours";
  if (tier === 200) return "3 hours";
  return "2 hours";
}

export function cartPackageBaristas(cups: number): number {
  const tier = recommendCartPackageCups(cups);
  if (tier === 300) return 3;
  if (tier === 200) return 2;
  return 1;
}

export function parseCartBrandingFlag(raw: unknown): boolean {
  if (raw === true || raw === 1) return true;
  const text = String(raw ?? "").trim().toLowerCase();
  return text === "true" || text === "yes" || text === "1" || text === "on";
}

export function cartBrandingFromNotes(notes: string | null | undefined): boolean {
  return new RegExp(CART_BRANDING_NOTE, "i").test(notes ?? "");
}

export function withCartBrandingNotes(notes: string | null | undefined, branding: boolean): string {
  const cleaned = String(notes ?? "")
    .replace(new RegExp(`^${CART_BRANDING_NOTE}\\.?\\s*`, "i"), "")
    .trim();
  if (!branding) return cleaned || "none";
  if (!cleaned || cleaned.toLowerCase() === "none") return `${CART_BRANDING_NOTE}.`;
  return `${CART_BRANDING_NOTE}. ${cleaned}`;
}

const CART_OAT_MILK_NOTE_RE = /\s*\bOat milk: (\d+) cups\b\.?/i;

/** Oat milk cups are kept in the booking notes, like branding, so no new column is needed. */
export function cartOatMilkCupsFromNotes(notes: string | null | undefined): number {
  return Number((notes ?? "").match(CART_OAT_MILK_NOTE_RE)?.[1] ?? 0);
}

const CART_DRINKS_NOTE_RE = /\s*\bDrinks: ([^.]*)\.?/i;
const CART_DRINKS_LATER = "to be confirmed";

/** Drinks the customer has chosen. Empty when they will decide later. */
export function cartDrinksFromNotes(notes: string | null | undefined): string[] {
  const listed = (notes ?? "").match(CART_DRINKS_NOTE_RE)?.[1]?.trim() ?? "";
  if (!listed || listed.toLowerCase() === CART_DRINKS_LATER) return [];
  return listed.split(",").map((d) => d.trim()).filter(Boolean);
}

/**
 * Rewrite the drinks and oat milk lines in the booking notes. A field left out
 * keeps what is there; an empty drinks list means the customer decides later.
 */
export function withCartMenuNotes(
  notes: string | null | undefined,
  menu: { drinks?: string[]; oatMilkCups?: number },
): string {
  const text = String(notes ?? "");
  const oatMilkCups = Math.round(menu.oatMilkCups ?? cartOatMilkCupsFromNotes(text));
  const drinks = menu.drinks ? menu.drinks.join(", ") || CART_DRINKS_LATER : text.match(CART_DRINKS_NOTE_RE)?.[1]?.trim();
  const cleaned = text.replace(CART_OAT_MILK_NOTE_RE, "").replace(CART_DRINKS_NOTE_RE, "").trim();
  const lines = [
    cleaned.toLowerCase() === "none" ? "" : cleaned.replace(/\.$/, ""),
    drinks ? `Drinks: ${drinks}` : "",
    oatMilkCups > 0 ? `Oat milk: ${oatMilkCups} cups` : "",
  ].filter(Boolean);
  return lines.length ? `${lines.join(". ")}.` : "none";
}

export function quoteCartBooking(
  cupSize: CartCupSize,
  cups: number,
  branding = false,
  oatMilkCups = 0,
): CartQuote {
  const requestedRaw = Math.round(Number(cups));
  const requestedCups = Number.isFinite(requestedRaw) && requestedRaw >= 1 ? requestedRaw : 1;
  const qty = resolveCartQuoteCups(requestedCups);
  const perCupRm = cupSize === "13oz" ? thirteenOzRate(qty) : sevenOzRate(qty);
  const drinksRm = roundMoney(perCupRm * qty);
  const eventChargeRm = CART_EVENT_CHARGE_RM;
  const brandingRm = branding ? CART_BRANDING_ADDON_RM : 0;
  // Never more oat milk cups than cups billed.
  const oatRaw = Math.round(Number(oatMilkCups));
  const oatCups = Number.isFinite(oatRaw) && oatRaw > 0 ? Math.min(oatRaw, qty) : 0;
  const oatMilkRm = roundMoney(oatCups * CART_OAT_MILK_RM_PER_CUP);
  return {
    cupSize,
    cups: qty,
    requestedCups,
    minimumPackageApplied: qty > requestedCups,
    perCupRm,
    drinksRm,
    eventChargeRm,
    brandingRm,
    oatMilkCups: oatCups,
    oatMilkRm,
    totalRm: roundMoney(drinksRm + eventChargeRm + brandingRm + oatMilkRm),
    depositRm: CART_DEPOSIT_RM,
  };
}

export function rmToSen(rm: number): number {
  return Math.round(roundMoney(rm) * 100);
}

export function senToRm(sen: number): number {
  return roundMoney(sen / 100);
}

/** Calendar date YYYY-MM-DD in Malaysia time. */
export function mytYmd(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: CART_MYT_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  januari: 1,
  feb: 2,
  february: 2,
  februari: 2,
  mar: 3,
  march: 3,
  mac: 3,
  apr: 4,
  april: 4,
  may: 5,
  mei: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  julai: 7,
  aug: 8,
  august: 8,
  ogos: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  oktober: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
  dis: 12,
  disember: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function ymdIfValid(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function nextUpcomingMonthDay(month: number, day: number, now: Date): string | null {
  const today = mytYmd(now);
  const year = Number(today.slice(0, 4));
  const thisYear = ymdIfValid(year, month, day);
  if (thisYear && thisYear >= today) return thisYear;
  return ymdIfValid(year + 1, month, day);
}

/**
 * Parse a customer/agent event date into YYYY-MM-DD.
 * Accepts ISO dates, D/M/Y, and "27 Dec 2026" / "27 December 2026".
 * Month + day without a year resolves to the next upcoming occurrence in MYT.
 */
export function parseCartEventDate(
  raw: string | null | undefined,
  now: Date = new Date(),
): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) return ymdIfValid(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dmy = text.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (dmy) return ymdIfValid(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]));

  const named = text.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[2].toLowerCase()];
    if (month) return ymdIfValid(Number(named[3]), month, Number(named[1]));
  }

  const namedAlt = text.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})$/);
  if (namedAlt) {
    const month = MONTHS[namedAlt[1].toLowerCase()];
    if (month) return ymdIfValid(Number(namedAlt[3]), month, Number(namedAlt[2]));
  }

  const namedNoYear = text.match(/^(\d{1,2})\s+([A-Za-z]+)$/);
  if (namedNoYear) {
    const month = MONTHS[namedNoYear[2].toLowerCase()];
    if (month) return nextUpcomingMonthDay(month, Number(namedNoYear[1]), now);
  }

  const namedAltNoYear = text.match(/^([A-Za-z]+)\s+(\d{1,2})$/);
  if (namedAltNoYear) {
    const month = MONTHS[namedAltNoYear[1].toLowerCase()];
    if (month) return nextUpcomingMonthDay(month, Number(namedAltNoYear[2]), now);
  }

  const dmyNoYear = text.match(/^(\d{1,2})[\/.\-](\d{1,2})$/);
  if (dmyNoYear) {
    return nextUpcomingMonthDay(Number(dmyNoYear[2]), Number(dmyNoYear[1]), now);
  }

  return null;
}

function ymdUtcMs(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Whole calendar days from today (MYT) until the event date. Negative if past. */
export function daysUntilCartEvent(eventDate: string, now: Date = new Date()): number | null {
  const eventYmd = parseCartEventDate(eventDate, now);
  if (!eventYmd) return null;
  const today = mytYmd(now);
  return Math.round((ymdUtcMs(eventYmd) - ymdUtcMs(today)) / 86_400_000);
}

export function cartPaymentModeForEventDate(
  eventDate: string,
  now: Date = new Date(),
): CartPaymentMode | null {
  const days = daysUntilCartEvent(eventDate, now);
  if (days == null || days < 0) return null;
  return days >= CART_BALANCE_DUE_DAYS ? "deposit" : "full_payment";
}

/** Clamp a requested closing discount to the RM 100 hard cap. Never exceeds RM 100. */
export function clampCartDiscountRm(requested: unknown): number {
  const n = typeof requested === "number" ? requested : Number(requested);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return roundMoney(Math.min(n, CART_MAX_DISCOUNT_RM));
}

export function cartDiscountFromStoredTotal(
  listedTotalRm: number,
  storedTotalRm: number | null | undefined,
): number {
  if (storedTotalRm == null || !Number.isFinite(Number(storedTotalRm))) return 0;
  const discount = roundMoney(listedTotalRm - Number(storedTotalRm));
  if (discount <= 0) return 0;
  if (discount > CART_MAX_DISCOUNT_RM) {
    throw new Error("Stored booking discount exceeds the RM 100 cap.");
  }
  return discount;
}

export function planCartPayment(
  cupSize: CartCupSize,
  cups: number,
  eventDate: string,
  now: Date = new Date(),
  discountRm: unknown = 0,
  branding = false,
  oatMilkCups = 0,
): CartPaymentPlan {
  const eventDateMyt = parseCartEventDate(eventDate, now);
  if (!eventDateMyt) {
    throw new Error("Event date must be a real calendar date (YYYY-MM-DD).");
  }
  const daysUntilEvent = daysUntilCartEvent(eventDateMyt, now);
  if (daysUntilEvent == null || daysUntilEvent < 0) {
    throw new Error("Event date is in the past.");
  }
  const quote = quoteCartBooking(cupSize, cups, branding, oatMilkCups);
  const discount = clampCartDiscountRm(discountRm);
  const listedTotalRm = quote.totalRm;
  const totalRm = roundMoney(Math.max(0, listedTotalRm - discount));
  const mode: CartPaymentMode = daysUntilEvent >= CART_BALANCE_DUE_DAYS ? "deposit" : "full_payment";
  const amountDueNowRm = mode === "deposit" ? CART_DEPOSIT_RM : totalRm;
  const remainingBalanceRm = roundMoney(totalRm - amountDueNowRm);
  return {
    mode,
    eventDateMyt,
    daysUntilEvent,
    quote,
    listedTotalRm,
    discountRm: discount,
    totalRm,
    amountDueNowRm,
    remainingBalanceRm,
    unitAmountSen: rmToSen(amountDueNowRm),
    depositRm: mode === "deposit" ? CART_DEPOSIT_RM : 0,
    paymentTerms: CART_PAYMENT_TERMS,
  };
}

export function remainingCartBalanceRm(totalRm: number, amountPaidRm: number): number {
  return roundMoney(Math.max(0, totalRm - amountPaidRm));
}

export function missingCartBookingFields(details: CartBookingDetails): string[] {
  const missing: string[] = [];
  if (!details.customerName?.trim()) missing.push("customer name");
  if (!parseCartEventDate(details.eventDate)) missing.push("event date");
  if (!details.eventTime?.trim()) missing.push("event time/duration");
  if (!details.location?.trim() || details.location.trim().length < 8) missing.push("full venue address");
  if (details.cupSize !== "7oz" && details.cupSize !== "13oz") missing.push("cup size (7 oz / 13 oz)");
  if (details.cups == null || !Number.isFinite(Number(details.cups)) || Number(details.cups) < 1) {
    missing.push("cup quantity/package tier");
  }
  if (details.packageNotes == null || !String(details.packageNotes).trim()) {
    missing.push("menu/setup notes (or 'none')");
  }
  return missing;
}

export function cartOatMilkLine(quote: Pick<CartQuote, "oatMilkCups" | "oatMilkRm">): string {
  return `Oat milk, ${quote.oatMilkCups} cups at RM ${CART_OAT_MILK_RM_PER_CUP.toFixed(2)}/cup = RM ${quote.oatMilkRm.toFixed(2)}`;
}

export function formatCartQuote(quote: CartQuote, plan?: CartPaymentPlan | null): string {
  const size = quote.cupSize === "13oz" ? "13 oz" : "7 oz";
  const lines = [
    `${quote.cups} cups (${size}) at RM ${quote.perCupRm.toFixed(2)}/cup = RM ${quote.drinksRm.toFixed(2)}`,
    ...(quote.minimumPackageApplied ? [CART_MIN_PACKAGE_NOTE] : []),
    `Event charge RM ${quote.eventChargeRm.toFixed(2)}`,
    ...(quote.brandingRm > 0 ? [`Custom cart and cup branding RM ${quote.brandingRm.toFixed(2)}`] : []),
    ...(quote.oatMilkRm > 0 ? [cartOatMilkLine(quote)] : []),
    `Total RM ${quote.totalRm.toFixed(2)}`,
  ];
  if (plan) {
    if (plan.discountRm > 0) {
      lines.push(`Closing discount: RM ${plan.discountRm.toFixed(2)}`);
      lines.push(`Discounted total: RM ${plan.totalRm.toFixed(2)}`);
    }
    if (plan.mode === "deposit") {
      lines.push(`Deposit to lock the booking: RM ${plan.amountDueNowRm.toFixed(2)}`);
      lines.push(`Remaining balance: RM ${plan.remainingBalanceRm.toFixed(2)}`);
      lines.push("Full balance payment is due 1 week (7 days) before the event.");
    } else {
      lines.push(`Full payment due now: RM ${plan.amountDueNowRm.toFixed(2)}`);
      lines.push("This event is within 7 days, so full payment is required upfront.");
    }
    lines.push(CART_PAYMENT_TERMS);
  } else {
    lines.push(`Deposit to lock the booking: RM ${quote.depositRm.toFixed(2)}`);
  }
  return lines.join("\n");
}

export interface CartCheckoutExpectation {
  paymentMode: CartCheckoutKind;
  unitAmountSen: number;
  plan: CartPaymentPlan;
}

/**
 * Recalculate the Stripe Checkout charge from the locked pricing table.
 * Never trust a client-supplied amount.
 */
export function expectedCartCheckout(input: {
  cupSize: CartCupSize;
  cups: number;
  eventDate: string;
  paymentMode?: string | null;
  unitAmountSen?: number | null;
  kind?: CartCheckoutKind;
  totalRm?: number | null;
  amountPaidRm?: number | null;
  discountRm?: number | null;
  branding?: boolean | null;
  oatMilkCups?: number | null;
  now?: Date;
}): CartCheckoutExpectation {
  const now = input.now ?? new Date();
  const branding = input.branding === true;
  const oatMilkCups = input.oatMilkCups ?? 0;
  const listedPlan = planCartPayment(input.cupSize, input.cups, input.eventDate, now, 0, branding, oatMilkCups);
  const storedDiscount =
    input.totalRm != null ? cartDiscountFromStoredTotal(listedPlan.listedTotalRm, input.totalRm) : 0;
  const requestedDiscount = input.discountRm != null ? clampCartDiscountRm(input.discountRm) : storedDiscount;
  if (input.discountRm != null && Number(input.discountRm) > CART_MAX_DISCOUNT_RM) {
    throw new Error("Discount cannot exceed RM 100.");
  }
  const plan = planCartPayment(
    input.cupSize,
    input.cups,
    input.eventDate,
    now,
    Math.max(storedDiscount, requestedDiscount),
    branding,
    oatMilkCups,
  );

  if (input.kind === "balance") {
    const totalRm = input.totalRm ?? plan.totalRm;
    if (roundMoney(totalRm) !== plan.totalRm) {
      throw new Error("Stored booking total does not match locked pricing.");
    }
    const paid = input.amountPaidRm ?? CART_DEPOSIT_RM;
    const remaining = remainingCartBalanceRm(plan.totalRm, paid);
    if (remaining <= 0) throw new Error("Booking has no remaining balance.");
    const unitAmountSen = rmToSen(remaining);
    if (input.unitAmountSen != null && Number(input.unitAmountSen) !== unitAmountSen) {
      throw new Error("Checkout amount does not match the remaining balance.");
    }
    return { paymentMode: "balance", unitAmountSen, plan };
  }

  if (input.paymentMode && input.paymentMode !== plan.mode) {
    throw new Error(
      `Payment mode must be ${plan.mode} for an event ${plan.daysUntilEvent} day(s) away.`,
    );
  }
  if (input.unitAmountSen != null && Number(input.unitAmountSen) !== plan.unitAmountSen) {
    throw new Error(
      `Checkout amount must be ${plan.unitAmountSen} sen for ${plan.mode}.`,
    );
  }
  return { paymentMode: plan.mode, unitAmountSen: plan.unitAmountSen, plan };
}

export function cartInvoiceNumber(bookingId: string, issuedAt: Date = new Date()): string {
  const ymd = mytYmd(issuedAt).replace(/-/g, "");
  const suffix = bookingId.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase() || "BOOK";
  return `CART-${ymd}-${suffix}`;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}
