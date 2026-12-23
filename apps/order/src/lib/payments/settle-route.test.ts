import { describe, expect, it } from "vitest";
import { mayAlsoBePaidOnStripe, shouldAskHostedGateway } from "./settle-route";

const o = (payment_method: string | null, payment_checkout_id: string | null) => ({ payment_method, payment_checkout_id });

describe("shouldAskHostedGateway", () => {
  it("asks the hosted gateway when an Apple/Google Pay order was switched to a hosted checkout", () => {
    // C-4937 and C-7242: paid at Revenue Monster, method still the first pick.
    expect(shouldAskHostedGateway(o("apple_pay", "1797861407894977430"))).toBe(true);
    expect(shouldAskHostedGateway(o("google_pay", "1797743491464992263"))).toBe(true);
  });

  it("leaves a Stripe-only order to Stripe", () => {
    expect(shouldAskHostedGateway(o("apple_pay", null))).toBe(false);
    expect(shouldAskHostedGateway(o("wallet", null))).toBe(false);
  });

  it("keeps covering ordinary hosted and iPay88 orders", () => {
    expect(shouldAskHostedGateway(o("fpx", "1"))).toBe(true);
    expect(shouldAskHostedGateway(o("fpx", null))).toBe(true);
    expect(shouldAskHostedGateway(o("apple_pay", "ipay88:C-1"))).toBe(true);
    expect(shouldAskHostedGateway(o(null, "1"))).toBe(true);
  });
});

describe("mayAlsoBePaidOnStripe", () => {
  it("is true only when a hosted checkout exists and the latest pick is a Stripe wallet", () => {
    expect(mayAlsoBePaidOnStripe(o("apple_pay", "1"))).toBe(true);
    expect(mayAlsoBePaidOnStripe(o("fpx", "1"))).toBe(false);
    expect(mayAlsoBePaidOnStripe(o("apple_pay", null))).toBe(false);
    expect(mayAlsoBePaidOnStripe(o(null, "1"))).toBe(false);
  });
});
