/**
 * Log lines that say how and when an order's payment was confirmed. No customer
 * details. Dependency-free so the root vitest run can load it.
 */

/** What noticed that the order was paid. */
export type SettledVia =
  | "webhook"
  | "poll"
  | "return_page"
  | "cron"
  | "cron_fast"
  | "cron_failed"
  | "cron_expire"
  | "create_guard"
  | "ipay88";

/**
 * RM transaction ids open with a UTC timestamp (YYMMDDHHMMSS). It is when the
 * payment was STARTED, not when it was paid: on TNG orders it lands 1-3 seconds
 * after the order is placed.
 */
export function rmPaymentStartedAt(transactionId: string | null | undefined): Date | null {
  const m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\d{8,}$/.exec(transactionId ?? "");
  if (!m) return null;
  const [yy, mo, d, h, mi, s] = m.slice(1).map(Number);
  const at = new Date(Date.UTC(2000 + yy, mo - 1, d, h, mi, s));
  // Date.UTC rolls 13th months and 32nd days over; that is not a timestamp.
  if (at.getUTCMonth() !== mo - 1 || at.getUTCDate() !== d || at.getUTCHours() !== h) return null;
  return at;
}

/** One-line, length-capped form of a value that came from outside. */
export function logSafe(value: unknown, max = 60): string {
  if (typeof value !== "string" || value === "") return "-";
  return value.replace(/[^\w:.+-]/g, "_").slice(0, max);
}

export function settleLogLine(o: {
  orderNumber: string;
  storeId: string;
  via: SettledVia;
  transactionId: string | null;
  createdAt: string;
  settledAt: Date;
}): string {
  const secsSince = (from: Date | null) =>
    from && !Number.isNaN(from.getTime()) ? String(Math.round((o.settledAt.getTime() - from.getTime()) / 1000)) : "-";
  return [
    "[settle]",
    `order=${o.orderNumber}`,
    `store=${o.storeId}`,
    `via=${o.via}`,
    `since_order_s=${secsSince(new Date(o.createdAt))}`,
    `since_payment_start_s=${secsSince(rmPaymentStartedAt(o.transactionId))}`,
    `tx=${logSafe(o.transactionId)}`,
  ].join(" ");
}

/**
 * The time fields on an RM transaction, whichever it returns. Comparing them
 * with our own settle time separates "customer paid late" from "we were told
 * late". RM's docs and live answers have differed before, so nothing is assumed
 * about which fields exist.
 */
export function rmTimesLogPart(raw: unknown): string {
  const item = (raw as { item?: Record<string, unknown> } | null)?.item;
  if (!item || typeof item !== "object") return "rm_times=none";
  const parts = Object.keys(item)
    .filter((k) => /(At|Time)$/.test(k) && typeof item[k] === "string")
    .map((k) => `rm_${logSafe(k, 30)}=${logSafe(item[k], 40)}`);
  return parts.length ? parts.join(" ") : "rm_times=none";
}
