import { describe, expect, it, vi } from "vitest";
import {
  fetchCoPurchasedProducts,
  parseCoPurchaseQuery,
  sanitizeCoPurchaseScores,
} from "../co-purchase";

describe("parseCoPurchaseQuery", () => {
  it("accepts a catalog product id and clamps the limit", () => {
    expect(parseCoPurchaseQuery("68ad6eaa59357c00074fdfc4", "30")).toEqual({
      ok: true,
      productId: "68ad6eaa59357c00074fdfc4",
      limit: 30,
    });
    expect(parseCoPurchaseQuery("68ad6eaa59357c00074fdfc4", 999)).toEqual({
      ok: true,
      productId: "68ad6eaa59357c00074fdfc4",
      limit: 50,
    });
  });

  it("rejects a missing or unsafe product id", () => {
    expect(parseCoPurchaseQuery(null, 20).ok).toBe(false);
    expect(parseCoPurchaseQuery("id;drop", 20).ok).toBe(false);
    expect(parseCoPurchaseQuery("", 20).ok).toBe(false);
  });
});

describe("sanitizeCoPurchaseScores", () => {
  it("keeps only paired_with + co_count and drops extra fields", () => {
    expect(
      sanitizeCoPurchaseScores([
        { paired_with: "68ad6eac59357c00074fe215", co_count: 849, secret: "nope" },
        { paired_with: "bad id", co_count: 1 },
        { paired_with: "68ad6eac59357c00074fe1d9", co_count: "12" },
      ]),
    ).toEqual([
      { paired_with: "68ad6eac59357c00074fe215", co_count: 849 },
      { paired_with: "68ad6eac59357c00074fe1d9", co_count: 12 },
    ]);
  });
});

describe("fetchCoPurchasedProducts", () => {
  it("returns co-purchase suggestions from the service-role RPC", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        { paired_with: "68ad6eac59357c00074fe215", co_count: 849 },
        { paired_with: "68ad6eac59357c00074fe1fd", co_count: 765 },
      ],
      error: null,
    });

    const scores = await fetchCoPurchasedProducts(
      { rpc },
      "68ad6eaa59357c00074fdfc4",
      30,
    );

    expect(rpc).toHaveBeenCalledWith("get_co_purchased_products", {
      for_product_id: "68ad6eaa59357c00074fdfc4",
      limit_count: 30,
    });
    expect(scores).toEqual([
      { paired_with: "68ad6eac59357c00074fe215", co_count: 849 },
      { paired_with: "68ad6eac59357c00074fe1fd", co_count: 765 },
    ]);
  });

  it("returns an empty list when the RPC is denied so Pair With can fall back", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "permission denied for function get_co_purchased_products" },
    });
    await expect(
      fetchCoPurchasedProducts({ rpc }, "68ad6eaa59357c00074fdfc4", 20),
    ).resolves.toEqual([]);
  });
});
