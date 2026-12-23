import { describe, expect, it } from "vitest";
import {
  canOnboardStore,
  connectStatusForOutlet,
  connectStatusLabel,
  isAccountReadyForDirectCharges,
  isPlatformStore,
  OUTLET_CONNECT_PROFILES,
} from "./stripe-connect";

describe("Stripe Connect outlet profiles", () => {
  it("maps each Sdn Bhd to its Maybank operating account", () => {
    expect(OUTLET_CONNECT_PROFILES["shah-alam"].maybankAccount).toBe("5622 6357 4384");
    expect(OUTLET_CONNECT_PROFILES.tamarind.legalName).toBe("CELSIUS COFFEE TAMARIND SDN. BHD.");
    expect(OUTLET_CONNECT_PROFILES.conezion.maybankAccount).toBe("5622 6366 2644");
  });

  it("keeps Shah Alam on the platform account", () => {
    expect(isPlatformStore("shah-alam")).toBe(true);
    expect(canOnboardStore("shah-alam")).toBe(false);
    expect(canOnboardStore("tamarind")).toBe(true);
    expect(canOnboardStore("conezion")).toBe(true);
  });
});

describe("connectStatusForOutlet", () => {
  it("labels HQ as the platform account", () => {
    expect(
      connectStatusForOutlet({
        storeId: "shah-alam",
        stripeAccountId: null,
        stripeOnboarded: false,
      }),
    ).toBe("platform");
    expect(connectStatusLabel("platform")).toBe("Platform account (HQ)");
  });

  it("labels missing, incomplete, and ready connected accounts", () => {
    expect(
      connectStatusForOutlet({ storeId: "tamarind", stripeAccountId: null, stripeOnboarded: false }),
    ).toBe("not_connected");
    expect(
      connectStatusForOutlet({
        storeId: "tamarind",
        stripeAccountId: "acct_123",
        stripeOnboarded: false,
      }),
    ).toBe("onboarding_incomplete");
    expect(
      connectStatusForOutlet({
        storeId: "conezion",
        stripeAccountId: "acct_456",
        stripeOnboarded: true,
      }),
    ).toBe("connected");
    expect(connectStatusLabel("connected")).toBe("Connected & Payouts Enabled");
  });
});

describe("isAccountReadyForDirectCharges", () => {
  it("requires charges_enabled and payouts_enabled", () => {
    expect(isAccountReadyForDirectCharges({ charges_enabled: true, payouts_enabled: true })).toBe(true);
    expect(isAccountReadyForDirectCharges({ charges_enabled: true, payouts_enabled: false })).toBe(false);
  });
});
