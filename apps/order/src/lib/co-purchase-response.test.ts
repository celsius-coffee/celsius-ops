import { describe, expect, it, vi } from "vitest";
import { loadCoPurchasedProductScores } from "./co-purchase-response";

describe("loadCoPurchasedProductScores", () => {
  it("returns co-purchase suggestions and no other product fields", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: [
        {
          paired_with: "68ad6eac59357c00074fe215",
          co_count: 849,
          product_name: "should-not-leak",
        },
      ],
      error: null,
    });

    const result = await loadCoPurchasedProductScores(
      { rpc },
      "68ad6eaa59357c00074fdfc4",
      "30",
    );

    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      scores: [{ paired_with: "68ad6eac59357c00074fe215", co_count: 849 }],
    });
    expect(rpc).toHaveBeenCalledWith("get_co_purchased_products", {
      for_product_id: "68ad6eaa59357c00074fdfc4",
      limit_count: 30,
    });
  });

  it("rejects a missing product id without querying", async () => {
    const rpc = vi.fn();
    const result = await loadCoPurchasedProductScores({ rpc }, null, 20);
    expect(result.status).toBe(400);
    expect(result.body.scores).toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});
