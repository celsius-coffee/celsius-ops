import { describe, expect, it, vi } from "vitest";
import {
  STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL,
  ensureWalletDomain,
  outletsWithFailingWallets,
  type DomainApi,
  type WalletDomain,
} from "./wallet-domains";

const SITE = "order.celsiuscoffee.com";
const OUTLET = { stripeAccount: "acct_outlet" };
const domain = (status = "active", enabled = true): WalletDomain => ({
  id: "pmd_1",
  enabled,
  apple_pay: { status },
  google_pay: { status },
});

function api(existing: WalletDomain[], validated = domain()) {
  return {
    list: vi.fn<DomainApi["list"]>(async () => ({ data: existing })),
    create: vi.fn<DomainApi["create"]>(async () => domain()),
    validate: vi.fn<DomainApi["validate"]>(async () => validated),
  };
}

describe("ensureWalletDomain", () => {
  it("registers the site on the outlet's own account when it is missing (the #1311 regression)", async () => {
    const a = api([]);
    expect(await ensureWalletDomain(a, SITE, OUTLET)).toEqual({ registered: true, problem: null });
    expect(a.create).toHaveBeenCalledWith({ domain_name: SITE }, OUTLET);
  });

  it("does nothing when the wallets are already active", async () => {
    const a = api([domain()]);
    expect(await ensureWalletDomain(a, SITE, OUTLET)).toEqual({ registered: false, problem: null });
    expect(a.create).not.toHaveBeenCalled();
    expect(a.validate).not.toHaveBeenCalled();
  });

  it("re-validates an inactive domain and reports it if it stays inactive", async () => {
    expect((await ensureWalletDomain(api([domain("inactive")]), SITE, OUTLET)).problem).toBeNull();
    const stuck = await ensureWalletDomain(api([domain("inactive")], domain("inactive")), SITE, OUTLET);
    expect(stuck.problem).toContain("apple_pay");
  });

  it("reports a domain someone disabled instead of switching it back on", async () => {
    const a = api([domain("active", false)]);
    expect((await ensureWalletDomain(a, SITE, OUTLET)).problem).toContain("disabled");
    expect(a.validate).not.toHaveBeenCalled();
  });
});

describe("outletsWithFailingWallets", () => {
  const orders = (store_id: string, paid: number, unpaid: number) => [
    ...Array.from({ length: paid }, () => ({ store_id, payment_provider_ref: "pi" })),
    ...Array.from({ length: unpaid }, () => ({ store_id, payment_provider_ref: null })),
  ];

  it("flags the outlets that broke in Dec 2026 and not the healthy one", () => {
    const day = [...orders("conezion", 2, 9), ...orders("tamarind", 0, 6), ...orders("shah-alam", 4, 2)];
    expect(outletsWithFailingWallets(day).map((f) => f.storeId)).toEqual(["conezion", "tamarind"]);
  });

  it("stays quiet on a handful of walk-aways", () => {
    expect(outletsWithFailingWallets(orders("tamarind", 0, 4))).toEqual([]);
  });
});

describe("Apple Pay association file", () => {
  it("points at Stripe's current hosted file, not the retired 404 URL", () => {
    expect(STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL).toBe(
      "https://stripe.com/files/apple-pay/apple-developer-merchantid-domain-association",
    );
  });
});
