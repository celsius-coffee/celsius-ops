import { describe, expect, it } from "vitest";
import { findDeliveryProblems, type DeliveryOrder } from "./order-delivery";

const now = new Date("2026-12-21T14:10:00Z");
const order = (o: Partial<DeliveryOrder>): DeliveryOrder => ({
  id: "1",
  order_number: "C-4937",
  store_id: "conezion",
  status: "pending",
  table_number: null,
  total: 5360,
  created_at: "2026-12-21T13:55:48Z",
  updated_at: null,
  prep_started_at: null,
  payment_checkout_id: null,
  kitchen_docket_printed_at: null,
  ...o,
});

describe("findDeliveryProblems", () => {
  it("flags an order still waiting on its payment page after 12 minutes", () => {
    const [p] = findDeliveryProblems([order({ payment_checkout_id: "179" })], now);
    expect(p.kind).toBe("UNCONFIRMED");
    expect(p.summary).toContain("RM53.60");
  });

  it("ignores a checkout the customer never opened, and a recent one", () => {
    expect(findDeliveryProblems([order({})], now)).toEqual([]);
    expect(
      findDeliveryProblems([order({ payment_checkout_id: "179", created_at: "2026-12-21T14:05:00Z" })], now),
    ).toEqual([]);
  });

  it("flags a confirmed order with no docket, timed from confirmation", () => {
    const confirmed = { status: "preparing", prep_started_at: "2026-12-21T14:05:00Z" };
    const [p] = findDeliveryProblems([order({ ...confirmed, table_number: "7" })], now);
    expect(p).toMatchObject({ kind: "UNPRINTED", minutes: 5 });
    expect(p.summary).toContain("table 7");
    // Old order, only just confirmed: the till still has time to print it.
    expect(
      findDeliveryProblems([order({ status: "preparing", prep_started_at: "2026-12-21T14:08:30Z" })], now),
    ).toEqual([]);
  });

  it("ignores printed and finished orders", () => {
    expect(
      findDeliveryProblems(
        [
          order({ status: "preparing", kitchen_docket_printed_at: "2026-12-21T13:57:00Z" }),
          order({ status: "completed" }),
          order({ status: "failed", payment_checkout_id: "179" }),
        ],
        now,
      ),
    ).toEqual([]);
  });
});
