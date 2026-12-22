/**
 * Which app/QR orders has the outlet probably not seen?
 *
 * Pure so it can be tested without a database. Two cases, both of which used to
 * be found only when the customer came to the counter:
 *   • UNPRINTED — payment confirmed, but no kitchen docket. The till sweeps for
 *     missed dockets every 90s, so 3 minutes means it isn't coming by itself.
 *   • UNCONFIRMED — the customer reached the payment page and we still can't
 *     tell whether they paid. Abandoned checkouts expire at about 10 minutes,
 *     so anything older is worth a look in the payment portal.
 */
export type DeliveryOrder = {
  id: string;
  order_number: string;
  store_id: string;
  status: string;
  table_number: string | null;
  total: number | null; // sen
  created_at: string;
  updated_at: string | null;
  prep_started_at: string | null;
  payment_checkout_id: string | null;
  kitchen_docket_printed_at: string | null;
};

export type DeliveryProblem = {
  kind: "UNPRINTED" | "UNCONFIRMED";
  order: DeliveryOrder;
  minutes: number;
  summary: string;
};

export const CONFIRMED_STATUSES = ["paid", "sent_to_kitchen", "preparing", "ready"];
const UNPRINTED_AFTER_MIN = 3;
const UNCONFIRMED_AFTER_MIN = 12;

export function findDeliveryProblems(orders: DeliveryOrder[], now: Date): DeliveryProblem[] {
  const problems: DeliveryProblem[] = [];
  for (const o of orders) {
    const where = o.table_number ? ` (table ${o.table_number})` : "";
    const amount = o.total != null ? `, RM${(o.total / 100).toFixed(2)}` : "";
    const minutesSince = (iso: string) => Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000);

    if (CONFIRMED_STATUSES.includes(o.status) && !o.kitchen_docket_printed_at) {
      const minutes = minutesSince(o.prep_started_at ?? o.updated_at ?? o.created_at);
      if (minutes < UNPRINTED_AFTER_MIN) continue;
      problems.push({
        kind: "UNPRINTED",
        order: o,
        minutes,
        summary: `${o.order_number}${where}${amount}: paid ${minutes} min ago, docket not printed. Make it now and check the till printer`,
      });
    } else if (o.status === "pending" && o.payment_checkout_id) {
      const minutes = minutesSince(o.created_at);
      if (minutes < UNCONFIRMED_AFTER_MIN) continue;
      problems.push({
        kind: "UNCONFIRMED",
        order: o,
        minutes,
        summary: `${o.order_number}${where}${amount}: payment unconfirmed for ${minutes} min. Check the payment portal before making it`,
      });
    }
  }
  return problems;
}
