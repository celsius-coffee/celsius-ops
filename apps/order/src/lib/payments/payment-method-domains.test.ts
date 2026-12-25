import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_WEB_PAYMENT_DOMAIN,
  STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL,
  ensurePaymentMethodDomain,
  webPaymentDomain,
} from "./payment-method-domains";

describe("webPaymentDomain", () => {
  it("reads the hostname from NEXT_PUBLIC_BASE_URL", () => {
    const prev = process.env.NEXT_PUBLIC_BASE_URL;
    process.env.NEXT_PUBLIC_BASE_URL = "https://order.celsiuscoffee.com/";
    expect(webPaymentDomain()).toBe("order.celsiuscoffee.com");
    process.env.NEXT_PUBLIC_BASE_URL = prev;
  });

  it("falls back to the production order host", () => {
    const prev = process.env.NEXT_PUBLIC_BASE_URL;
    delete process.env.NEXT_PUBLIC_BASE_URL;
    expect(webPaymentDomain()).toBe(DEFAULT_WEB_PAYMENT_DOMAIN);
    process.env.NEXT_PUBLIC_BASE_URL = prev;
  });
});

describe("ensurePaymentMethodDomain", () => {
  it("does nothing when the domain is already registered", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers["Stripe-Account"]).toBe("acct_conezion");
      return new Response(JSON.stringify({ data: [{ domain_name: "order.celsiuscoffee.com", enabled: true }] }), {
        status: 200,
      });
    });

    const result = await ensurePaymentMethodDomain({
      secretKey: "sk_test",
      stripeAccountId: "acct_conezion",
      domain: "order.celsiuscoffee.com",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ ok: true, created: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("registers the domain on the connected account when it is missing", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/payment_method_domains?")) {
        return new Response(JSON.stringify({ data: [] }), { status: 200 });
      }
      expect(init?.method).toBe("POST");
      expect(String(init?.body)).toContain("domain_name=order.celsiuscoffee.com");
      return new Response(JSON.stringify({ id: "pmd_123" }), { status: 200 });
    }) as unknown as typeof fetch;

    const result = await ensurePaymentMethodDomain({
      secretKey: "sk_test",
      stripeAccountId: "acct_tamarind",
      domain: "order.celsiuscoffee.com",
      fetchImpl,
    });

    expect(result).toEqual({ ok: true, created: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("Apple Pay association file", () => {
  it("points at Stripe's current hosted file, not the retired 404 URL", () => {
    expect(STRIPE_APPLE_PAY_DOMAIN_ASSOCIATION_URL).toBe(
      "https://stripe.com/files/apple-pay/apple-developer-merchantid-domain-association",
    );
  });
});
