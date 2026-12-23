/**
 * Reading Revenue Monster's payment callback (the "notify URL").
 *
 * RM's documented payload nests OUR order under `data.order`; the top-level
 * `data.referenceId` is RM's own payment reference, not our order:
 *
 *   { "eventType": "PAYMENT_WEB_ONLINE",
 *     "data": { "transactionId": "1903…", "referenceId": "1010…",
 *               "status": "SUCCESS", "transactionAt": "…",
 *               "order": { "id": "C-6319-lvk0a2b3", "additionalData": "<order UUID>" } } }
 *
 * https://doc.revenuemonster.my/docs/payment/webpayment/notify-url
 *
 * The payload is unauthenticated input: it only ever picks which order to
 * re-query at RM. It never settles anything on its own.
 */

export interface RmCallbackTarget {
  orderId?: string;
  orderNumber?: string;
}

export interface RmCallback {
  target: RmCallbackTarget | null;
  /** Which field named the order; "none" means we could not tell. */
  matchedBy: "order.additionalData" | "order.id" | "additionalData" | "referenceId" | "none";
  transactionId?: string;
  /** Only fields that are safe to log: no payee, order detail or amounts. */
  status: string | null;
  method: string | null;
  transactionAt: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_NUMBER = /^[A-Z]{1,4}-[A-Z0-9]+$/;

function str(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** createPayment sends "<order_number>-<base36 timestamp>" as RM's order id.
 *  The suffix is lowercase and >=6 chars, so it never collides with an order
 *  number's own digits-only or UPPERCASE tail (C-0937 / C-LVU802). Returns
 *  undefined for anything that isn't one of our order numbers. */
function orderNumberFrom(rmOrderId: string | undefined): string | undefined {
  const base = rmOrderId?.replace(/-[0-9a-z]{6,}$/, "");
  return base && ORDER_NUMBER.test(base) ? base : undefined;
}

/** Keep log lines to one line of plain characters: this is public input. */
function loggable(value: unknown): string | null {
  const s = str(value);
  return s ? s.replace(/[^\w:.+-]/g, "").slice(0, 40) || null : null;
}

export function parseRmCallback(body: unknown): RmCallback {
  const data = record(record(body).data);
  const order = record(data.order);

  const details = {
    transactionId: str(data.transactionId),
    status: loggable(data.status),
    method: loggable(data.method),
    transactionAt: loggable(data.transactionAt),
  };

  // The order UUID is unambiguous, so prefer it over the order number.
  // The un-nested fields are kept as a fallback for older payload shapes.
  const nestedUuid = str(order.additionalData);
  if (nestedUuid && UUID.test(nestedUuid)) {
    return { ...details, target: { orderId: nestedUuid }, matchedBy: "order.additionalData" };
  }
  const flatUuid = str(data.additionalData);
  if (flatUuid && UUID.test(flatUuid)) {
    return { ...details, target: { orderId: flatUuid }, matchedBy: "additionalData" };
  }
  const nestedNumber = orderNumberFrom(str(order.id));
  if (nestedNumber) {
    return { ...details, target: { orderNumber: nestedNumber }, matchedBy: "order.id" };
  }
  const flatNumber = orderNumberFrom(str(data.referenceId));
  if (flatNumber) {
    return { ...details, target: { orderNumber: flatNumber }, matchedBy: "referenceId" };
  }
  return { ...details, target: null, matchedBy: "none" };
}

/** Whole seconds from RM's paid time to `now`, or null if RM gave none. */
export function secondsSincePaid(transactionAt: string | null, now: number = Date.now()): number | null {
  if (!transactionAt) return null;
  const at = Date.parse(transactionAt);
  return Number.isNaN(at) ? null : Math.round((now - at) / 1000);
}
