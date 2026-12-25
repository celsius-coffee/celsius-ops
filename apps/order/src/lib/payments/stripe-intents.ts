/**
 * One order can hold several PaymentIntents once a customer changes payment
 * method. These helpers keep at most one of them payable and make sure the
 * right one decides the order.
 *
 * Dependency-free so the root vitest run can load it.
 */

type Intent = { id: string; status: string; metadata?: Record<string, string> | null };
type RequestOptions = { stripeAccount: string } | undefined;

/** The slice of `stripe.paymentIntents` used here. */
export type IntentApi = {
  retrieve(id: string, options?: RequestOptions): PromiseLike<Intent>;
  cancel(
    id: string,
    params: { cancellation_reason: typeof SUPERSEDED_REASON },
    options?: RequestOptions,
  ): PromiseLike<Intent>;
};

/**
 * Cancellation reason set ONLY when the customer moved to another payment
 * method. The order is still live, so the webhook must not fail it.
 */
export const SUPERSEDED_REASON = "abandoned" as const;

const MONEY_TAKEN = new Set(["succeeded", "processing", "requires_capture"]);

/**
 * Close the intent the customer is leaving, before a second way to pay exists.
 * "already_paid" means money moved (or is moving): don't start another payment.
 * Throws when Stripe can't be asked; callers must not go on to charge again.
 */
export async function retireIntent(
  api: IntentApi,
  opts: { intentId: string; orderId: string; options: RequestOptions },
): Promise<"retired" | "already_paid"> {
  const intent = await api.retrieve(opts.intentId, opts.options);
  if (intent.metadata?.orderId !== opts.orderId) throw new Error("Payment does not belong to this order");
  if (MONEY_TAKEN.has(intent.status)) return "already_paid";
  if (intent.status === "canceled") return "retired";
  try {
    await api.cancel(opts.intentId, { cancellation_reason: SUPERSEDED_REASON }, opts.options);
    return "retired";
  } catch (err) {
    // Paid between the check and the cancel: Stripe refuses to cancel it.
    const now = await api.retrieve(opts.intentId, opts.options);
    if (MONEY_TAKEN.has(now.status)) return "already_paid";
    throw err;
  }
}

/** The intent that decides an order: a paid one, else the newest still open. */
export function decidingIntent<T extends { status: string; created: number }>(intents: T[]): T | undefined {
  const newestFirst = [...intents].sort((a, b) => b.created - a.created);
  return (
    newestFirst.find((i) => i.status === "succeeded") ??
    newestFirst.find((i) => i.status !== "canceled") ??
    newestFirst[0]
  );
}
