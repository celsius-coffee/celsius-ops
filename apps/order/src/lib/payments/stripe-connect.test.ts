import { describe, expect, it } from "vitest";
import {
  PLATFORM_STORE_ID,
  connectedAccountForDirectCharge,
  isAccountReadyForDirectCharges,
  stripeAccountHeaders,
  stripeAccountRequestOptions,
  webhookSigningSecrets,
} from "./stripe-connect";

describe("connectedAccountForDirectCharge", () => {
  it("keeps Shah Alam HQ on the platform account even if Connect fields are set", () => {
    expect(
      connectedAccountForDirectCharge(PLATFORM_STORE_ID, {
        store_id: PLATFORM_STORE_ID,
        stripe_account_id: "acct_hq",
        stripe_onboarded: true,
      }),
    ).toBeNull();
  });

  it("routes an onboarded Tamarind outlet to its connected account", () => {
    expect(
      connectedAccountForDirectCharge("tamarind", {
        store_id: "tamarind",
        stripe_account_id: "acct_tamarind",
        stripe_onboarded: true,
      }),
    ).toBe("acct_tamarind");
  });

  it("falls back to the platform account when onboarding is incomplete", () => {
    expect(
      connectedAccountForDirectCharge("conezion", {
        store_id: "conezion",
        stripe_account_id: "acct_conezion",
        stripe_onboarded: false,
      }),
    ).toBeNull();
  });

  it("falls back when stripe_account_id is missing", () => {
    expect(
      connectedAccountForDirectCharge("tamarind", {
        store_id: "tamarind",
        stripe_account_id: null,
        stripe_onboarded: true,
      }),
    ).toBeNull();
  });
});

describe("stripeAccount request helpers", () => {
  it("omits Connect options for platform charges", () => {
    expect(stripeAccountRequestOptions(null)).toBeUndefined();
    expect(stripeAccountHeaders(null)).toEqual({});
  });

  it("passes stripeAccount for Direct Charges", () => {
    expect(stripeAccountRequestOptions("acct_123")).toEqual({ stripeAccount: "acct_123" });
    expect(stripeAccountHeaders("acct_123")).toEqual({ "Stripe-Account": "acct_123" });
  });
});

describe("isAccountReadyForDirectCharges", () => {
  it("requires both charges and payouts", () => {
    expect(isAccountReadyForDirectCharges({ charges_enabled: true, payouts_enabled: true })).toBe(true);
    expect(isAccountReadyForDirectCharges({ charges_enabled: true, payouts_enabled: false })).toBe(false);
    expect(isAccountReadyForDirectCharges({ charges_enabled: false, payouts_enabled: true })).toBe(false);
  });
});

describe("webhookSigningSecrets", () => {
  it("tries the platform secret then the Connect secret", () => {
    const prevPlatform = process.env.STRIPE_WEBHOOK_SECRET;
    const prevConnect = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_platform";
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_connect";
    expect(webhookSigningSecrets()).toEqual(["whsec_platform", "whsec_connect"]);
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "";
    expect(webhookSigningSecrets()).toEqual(["whsec_platform"]);
    process.env.STRIPE_WEBHOOK_SECRET = prevPlatform;
    process.env.STRIPE_CONNECT_WEBHOOK_SECRET = prevConnect;
  });
});
