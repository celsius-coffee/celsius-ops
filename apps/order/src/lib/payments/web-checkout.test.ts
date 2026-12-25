import { describe, expect, it } from "vitest";
import {
  isHostedCheckoutMethod,
  isStripeWalletMethod,
  providerForCheckoutMethod,
  shouldRestartPaymentOnMethodChange,
} from "./web-checkout";

describe("web checkout method routing", () => {
  it("treats Apple Pay and Google Pay as Stripe wallets", () => {
    expect(isStripeWalletMethod("apple_pay")).toBe(true);
    expect(isStripeWalletMethod("google_pay")).toBe(true);
    expect(isStripeWalletMethod("card")).toBe(false);
    expect(isStripeWalletMethod("fpx")).toBe(false);
    expect(isStripeWalletMethod("tng")).toBe(false);
  });

  it("treats card, FPX, and e-wallets as hosted checkout methods", () => {
    expect(isHostedCheckoutMethod("card")).toBe(true);
    expect(isHostedCheckoutMethod("fpx")).toBe(true);
    expect(isHostedCheckoutMethod("tng")).toBe(true);
    expect(isHostedCheckoutMethod("boost")).toBe(true);
    expect(isHostedCheckoutMethod("shopeepay")).toBe(true);
    expect(isHostedCheckoutMethod("grabpay")).toBe(true);
    expect(isHostedCheckoutMethod("apple_pay")).toBe(false);
  });

  it("reads provider from gateway config and falls back to the live split", () => {
    const methods = [
      { method_id: "apple_pay", provider: "stripe" },
      { method_id: "fpx", provider: "revenue_monster" },
      { method_id: "tng", provider: "revenue_monster" },
    ];
    expect(providerForCheckoutMethod("apple_pay", methods)).toBe("stripe");
    expect(providerForCheckoutMethod("fpx", methods)).toBe("revenue_monster");
    expect(providerForCheckoutMethod("tng", methods)).toBe("revenue_monster");
    expect(providerForCheckoutMethod("apple_pay", null)).toBe("stripe");
    expect(providerForCheckoutMethod("fpx", null)).toBe("revenue_monster");
  });

  it("restarts payment when the customer changes method after an order exists", () => {
    expect(shouldRestartPaymentOnMethodChange("apple_pay", "fpx", "order-1")).toBe(true);
    expect(shouldRestartPaymentOnMethodChange("apple_pay", "tng", "order-1")).toBe(true);
    expect(shouldRestartPaymentOnMethodChange("fpx", "apple_pay", "order-1")).toBe(true);
    expect(shouldRestartPaymentOnMethodChange("apple_pay", "apple_pay", "order-1")).toBe(false);
    expect(shouldRestartPaymentOnMethodChange("card", "fpx", null)).toBe(false);
  });
});
