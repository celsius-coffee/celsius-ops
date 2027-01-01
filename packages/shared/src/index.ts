// ─── Re-exports from submodules ─────────────────────────
export { cn } from "./cn";
// ─── Canonical domain entities (shared by order + loyalty) ───
export type {
  Brand,
  Outlet,
  Member,
  PointTransaction,
  Redemption,
  Campaign,
  SMSLog,
  StaffUser,
  TopSpender,
  DashboardStats,
  IssuedReward,
} from "./domain";
export {
  OUTLET_IDS,
  OUTLET_LABELS,
  OUTLET_FULL_NAMES,
  OUTLET_CITIES,
  OUTLET_OPTIONS,
  outletLabel,
  outletFullName,
} from "./outlets";
export type { OutletId } from "./outlets";
export { checkRateLimit, RATE_LIMITS } from "./rate-limit";
export type { RateLimitConfig } from "./rate-limit";
export { checkCronAuth } from "./cron-auth";
export type { CronAuthResult } from "./cron-auth";
export {
  CART_DEPOSIT_RM,
  CART_MAX_DISCOUNT_RM,
  CART_MIN_PACKAGE_CUPS,
  CART_MIN_PACKAGE_NOTE,
  CART_EVENT_CHARGE_RM,
  CART_BRANDING_ADDON_RM,
  CART_BRANDING_NOTE,
  CART_OAT_MILK_RM_PER_CUP,
  CART_BALANCE_DUE_DAYS,
  CART_PAYMENT_TERMS,
  quoteCartBooking,
  parseCartBrandingFlag,
  cartBrandingFromNotes,
  withCartBrandingNotes,
  cartOatMilkCupsFromNotes,
  cartDrinksFromNotes,
  withCartMenuNotes,
  cartOatMilkLine,
  formatCartQuote,
  sevenOzRate,
  thirteenOzRate,
  recommendCartPackageCups,
  resolveCartQuoteCups,
  cartPackageDuration,
  cartPackageBaristas,
  rmToSen,
  senToRm,
  mytYmd,
  parseCartEventDate,
  daysUntilCartEvent,
  cartPaymentModeForEventDate,
  planCartPayment,
  clampCartDiscountRm,
  cartDiscountFromStoredTotal,
  remainingCartBalanceRm,
  missingCartBookingFields,
  expectedCartCheckout,
  cartInvoiceNumber,
} from "./cart-booking-pricing";
export type {
  CartCupSize,
  CartQuote,
  CartPaymentMode,
  CartCheckoutKind,
  CartPaymentPlan,
  CartBookingDetails,
} from "./cart-booking-pricing";
export {
  CART_STATUS_QUOTED,
  CART_STATUS_AWAITING_DEPOSIT,
  CART_STATUS_AWAITING_FULL,
  CART_STATUS_AWAITING_BALANCE,
  CART_STATUS_DEPOSIT_PAID,
  CART_STATUS_PAID_IN_FULL,
  CART_STATUS_CANCELLED,
  cartAmountPaidRm,
  expectedCartPaymentSen,
  confirmCartPaymentState,
  selectCartBalanceReminders,
  isCartBalanceReminderDue,
  cartCheckoutKindFromMetadata,
  isCartCheckoutSessionPaid,
  cartBookingBlocksNewQuote,
  expirePreviousCheckoutSession,
  cartPaidPageState,
  CART_PAID_PAGE_COPY,
  matchCartCheckoutSessionForPaymentIntent,
} from "./cart-booking-payment";
export type {
  CartPaymentBookingState,
  CartPaymentConfirmationInput,
  CartPaymentConfirmationResult,
  CartBalanceReminderCandidate,
  CartPaidPageState,
  CartCheckoutSessionMatch,
} from "./cart-booking-payment";
export {
  CART_CLOSING_FALLBACK_REPLY,
  CART_EVENTS_HERO_IMAGE_URL,
  CART_EVENTS_PHOTO_CAPTION,
  CART_EVENT_DRINK_MENU,
  cartFirstEnquiryReply,
  isSimpleCartOpener,
  isCartDiscountRequest,
  CART_BOOKING_PAGE_URL,
  CART_ADJUST_BUTTON_ID,
  CART_ADJUST_BUTTON_TITLE,
  CART_PROCEED_BUTTON_ID,
  CART_PROCEED_BUTTON_TITLE,
  CART_SHARE_LOCATION_BUTTON_ID,
  CART_SHARE_LOCATION_BUTTON_TITLE,
  CART_QUOTE_ACTIONS_BODY,
  CART_QUOTE_PIN_ACTIONS_BODY,
  cartQuoteActionsBody,
  CART_PAY_DEPOSIT_CTA,
  CART_PAY_FULL_CTA,
  WHATSAPP_REPLY_BUTTON_BODY_MAX,
  CART_QUOTATION_PAYMENT_TERMS,
  cartQuotationPayLine,
  cartPayCtaLabel,
  buildCartQuotationWhatsAppBody,
  buildCartPayCtaBody,
  cartQuotationBodyExceedsWhatsAppLimit,
  CART_CHECKOUT_UNAVAILABLE_REPLY,
  cartVenueSavedReply,
  CART_DISCOUNT_HOLD_REPLY,
  CART_FLOW_DETAILS_INTRO,
  CART_FLOW_ADJUST_INTRO,
  formatCartCustomerDate,
  formatCartRm,
  cartFirstName,
  buildCartShortQuoteBody,
  buildCartSameQuoteReply,
  cartSmallPartyNote,
  isCartTypedQuestion,
  looksLikeCartVenueText,
  buildCartDiscountHoldReply,
  buildCartQuoteReminder,
  buildCartDepositReminder,
  CART_ALREADY_PAID_REPLY,
  CART_SUPPORT_EMAIL,
  containsCartEmoji,
  stripCartWhatsAppCopy,
  cartDepositPaidMessage,
  cartPaidInFullMessage,
  cartBalanceReminderMessage,
  cartInvoiceCaption,
  cartPaidInvoiceCaption,
} from "./cart-booking-copy";
export {
  isWhatsAppCloudConfigured,
  isWhatsAppUserId,
  whatsAppAddress,
  whatsAppRecipient,
  whatsAppContactLabel,
  phoneTypedInMessage,
  sendWhatsAppCloudText,
  sendWhatsAppCloudTemplate,
  sendWhatsAppCloudDocument,
  sendWhatsAppCloudPdf,
  sendWhatsAppCloudFlow,
  sendWhatsAppCloudLocationRequest,
  sendWhatsAppCloudImage,
  sendWhatsAppCloudCtaUrl,
  sendWhatsAppCloudReplyButtons,
  buildWhatsAppCloudFlowPayload,
  buildWhatsAppCloudLocationRequestPayload,
  buildWhatsAppCloudImagePayload,
  buildWhatsAppCloudCtaUrlPayload,
  buildWhatsAppCloudReplyButtonsPayload,
  uploadWhatsAppCloudMedia,
  describeWhatsAppSendError,
} from "./whatsapp-cloud";
export type { WhatsAppCloudSendResult } from "./whatsapp-cloud";
export {
  CART_BOOKING_FLOW_CTA,
  CART_BOOKING_FLOW_SCREEN,
  CART_BOOKING_FLOW_VERSION,
  CART_BOOKING_FLOW_JSON,
  CART_BOOKING_FLOW_MESSAGE_BODY,
  CART_LOCATION_REQUEST_BODY,
  CART_FLOW_CUP_QUANTITIES,
  CART_VENUE_PENDING,
  cartBookingFlowId,
  isCartBookingFlowConfigured,
  formatCartVenueLocation,
  formatCartVenueText,
  parseCartCupSize,
  parseCartFlowCups,
  parseRequestedCartCups,
  parseCartFlowDrinks,
  parseCartFlowOatMilkCups,
  parseCartBookingFlowResponse,
  cartFlowSummary,
  cartVenueConfirmationLabel,
  cartVenueIsPending,
  cartVenueForCheckout,
  buildCartFlowPrefillData,
  cartFlowNavigateData,
  validateCartFlowCloudPayload,
  parseCartQuoteEdit,
  cartStartTimeIdFromEventTime,
  CART_FLOW_DRINK_OPTIONS,
  CART_FLOW_EVENT_TYPES,
  parseCartFlowEventType,
} from "./cart-booking-flow";
export type {
  CartVenuePin,
  FormattedCartVenue,
  ParsedCartBookingFlow,
  CartFlowPrefillData,
  CartQuoteEdit,
} from "./cart-booking-flow";
// Cart invoice PDF uses pdf-lib. Import from
// `@celsius/shared/src/cart-booking-invoice` in server code only, never the barrel.
export { checkCsrf } from "./csrf";
export type { CsrfOptions } from "./csrf";
export { applySecurityHeaders, buildCsp } from "./security-headers";
export type { SecurityHeadersOptions } from "./security-headers";
export { createSupabaseClient, createSupabaseAdmin } from "./supabase";
export {
  formatPoints,
  formatCurrency,
  formatRM,
  formatPhone,
  formatPhoneLocal,
  toStoragePhone,
  toLocalPhone,
  generateRedemptionCode,
  getProgressPercentage,
  getTimeAgo,
} from "./format";
export { sendSMS, getSMSProvider, providerAutoPrependsSender, resolveSmsProvider } from "./sms";
export type { SMSProvider, SMSProviderName } from "./sms";
export { filterModifiersForChannel } from "./modifier-channels";
export type { ModifierChannel, ModifierGroupLike, ModifierOptionLike } from "./modifier-channels";
// OTP is intentionally NOT re-exported here — it imports node:crypto,
// which Turbopack pulls into every consumer of this barrel (including
// Edge Middleware + client bundles) and crashes the build. API routes
// that need OTP should `import { ... } from "@celsius/shared/src/otp"`
// directly, or alias via their own local wrapper.

// ─── Loyalty ─────────────────────────────────────────────
// Canonical reward-fetch helpers used by BOTH apps/order (Pickup) and
// apps/pos. Single source of truth so the two surfaces never drift on
// filter logic or response shape.
export { fetchActiveVouchersForMember } from "./loyalty/active-vouchers";
export type {
  ActiveVoucher,
  VoucherSource,
  VoucherDiscountType,
} from "./loyalty/active-vouchers";
export { fetchAffordableCatalogForMember } from "./loyalty/affordable-catalog";
export type { AffordableCatalogReward } from "./loyalty/affordable-catalog";
export { countRewardsWaiting } from "./loyalty/rewards-count";
export type { CountableVoucher } from "./loyalty/rewards-count";
export { markVoucherUsed } from "./loyalty/mark-voucher-used";
export type { MarkVoucherUsedResult } from "./loyalty/mark-voucher-used";
export { computeVoucherDiscount, legacyDescriptorToSpec } from "./loyalty/discount-engine";
export type {
  DiscountCartLine,
  VoucherDiscountSpec,
  DiscountResult,
  DiscountReason,
} from "./loyalty/discount-engine";
export { isPromoLiveNow } from "./loyalty/promo-eligibility";
export type { PromoSchedule } from "./loyalty/promo-eligibility";
export { suggestPairs } from "./loyalty/suggest-pairs";
export type { SuggestedPair, PairChannel } from "./loyalty/suggest-pairs";
export {
  fetchCoPurchasedProducts,
  parseCoPurchaseQuery,
  sanitizeCoPurchaseScores,
} from "./loyalty/co-purchase";
export type { CoPurchaseScore } from "./loyalty/co-purchase";
// NOTE: the promotion engine lives in ./loyalty/promo-engine but is
// deliberately NOT re-exported here. It imports node `crypto` (ledger row
// ids), so — like ./otp — it must be imported via its subpath
// `@celsius/shared/src/loyalty/promo-engine` from server code only, to keep
// it out of client bundles.
// Discount-spec helpers (voucher_templates row → engine spec; order items →
// engine cart) — moved here so POS, native, and QR-table build them identically.
export {
  DISCOUNT_SPEC_COLUMNS,
  rowToDiscountSpec,
  buildEngineCart,
  inlineSpecFromIssued,
  specToRegisterDescriptor,
} from "./loyalty/discount-spec";
export type {
  DiscountSpecRow,
  IssuedRewardInlineSpec,
  RegisterDiscountDescriptor,
} from "./loyalty/discount-spec";
// Single source of truth for resolving + computing an applied order reward
// (wallet voucher OR catalog) — used by every server redemption route.
export { resolveOrderReward } from "./loyalty/order-reward";
export type { ResolvedOrderReward } from "./loyalty/order-reward";

// Order number format: CC-{OUTLET_CODE}-{SEQUENCE}
export function generateOrderNumber(outletCode: string, sequence: number): string {
  return `CC-${outletCode}-${String(sequence).padStart(4, "0")}`;
}

// Outlet codes derived from outlet names
export const OUTLET_CODES: Record<string, string> = {
  "Celsius Coffee IOI Conezion": "IOI",
  "Celsius Coffee Nilai": "NLI",
  "Celsius Coffee Shah Alam": "SHA",
  "Celsius Coffee Tamarind": "TMR",
};

export const STORAGE_AREAS = ["Fridge", "Dry Store", "Counter", "Display", "Back Store"] as const;
export type StorageArea = (typeof STORAGE_AREAS)[number];

export const ADJUSTMENT_REASONS = [
  "Wastage/Spillage",
  "Breakage",
  "Expired",
  "Used but not recorded",
  "Theft/Loss",
  "Other",
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export const ORDER_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Pending Approval",
  APPROVED: "Approved",
  SENT: "Sent to Supplier",
  AWAITING_DELIVERY: "Awaiting Delivery",
  PARTIALLY_RECEIVED: "Partially Received",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

// Format WhatsApp order message
export function formatWhatsAppOrder(params: {
  outletName: string;
  orderNumber: string;
  date: string;
  items: Array<{ name: string; quantity: number; uom: string }>;
  deliveryDate?: string;
  address?: string;
  notes?: string;
}): string {
  const { outletName, orderNumber, date, items, deliveryDate, address, notes } = params;

  const lines = items.map((item, i) => {
    // Strip a redundant leading "1 " from the pack label and separate qty with "×" so the order
    // quantity never runs into a unit that starts with a number (e.g. "2 1 Cake (12 slices)").
    const unit = item.uom.replace(/^\s*1\s+/, "").trim();
    return `${i + 1}. ${item.name}: ${item.quantity} × ${unit}`;
  });
  return [
    "Hi, please find our purchase order below.",
    [`*Purchase order ${orderNumber}*`, `Outlet: ${outletName}`, address && `Address: ${address}`, `Order date: ${date}`, deliveryDate && `Delivery date: ${deliveryDate}`]
      .filter(Boolean).join("\n"),
    lines.join("\n"),
    notes && `Notes: ${notes}`,
    "Kindly confirm the items and the delivery date. Thank you.",
    "Celsius Coffee Procurement",
  ].filter(Boolean).join("\n\n");
}

// Calculate variance percentage
export function calcVariance(expected: number, actual: number): { amount: number; percentage: number } {
  const amount = actual - expected;
  const percentage = expected > 0 ? (amount / expected) * 100 : 0;
  return { amount, percentage };
}

// Determine urgency based on stock vs par levels
export type StockUrgency = "URGENT" | "RESTOCK_SOON" | "OK" | "OVERSTOCK";

export function getStockUrgency(
  currentStock: number,
  reorderPoint: number,
  parLevel: number,
  maxLevel: number | null,
  avgDailyUsage: number
): StockUrgency {
  if (maxLevel && currentStock > maxLevel) return "OVERSTOCK";
  if (currentStock < avgDailyUsage) return "URGENT";
  if (currentStock < reorderPoint) return "RESTOCK_SOON";
  return "OK";
}

// ─── Sentry secret scrubbing ─────────────────────────
export { scrubSecrets, scrubSentryEvent } from "./sentry-scrub";

// ─── Startup env validation ─────────────────────────
export { validateEnv, formatEnvReport, checkEnvAtBoot, type EnvSpec, type EnvProblems, type EnvCheckResult } from "./env";

// ─── Sales period definitions (one source of truth for "this week/month") ───
export {
  mytToday,
  dowMYT,
  addDaysMYT,
  startOfWeekMYT,
  startOfMonthMYT,
  endOfMonthMYT,
  salesPeriodRange,
} from "./sales-periods";
export type { SalesMode, SalesRange } from "./sales-periods";
export * from "./po-approval";
