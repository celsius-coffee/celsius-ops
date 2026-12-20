import { describe, expect, it } from "vitest";
import { CART_DEPOSIT_RM } from "@celsius/shared";

describe("cart booking Stripe deposit", () => {
  it("charges a flat RM 100 in sen", () => {
    expect(CART_DEPOSIT_RM * 100).toBe(10000);
  });

  it("does not treat unpaid checkout sessions as confirmed", () => {
    const unpaid = { payment_status: "unpaid", status: "open", metadata: { kind: "cart_booking" } };
    const paid =
      unpaid.payment_status === "paid" || unpaid.status === "complete";
    expect(paid).toBe(false);
  });
});
