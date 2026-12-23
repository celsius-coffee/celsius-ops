import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");

function read(rel: string): string {
  return readFileSync(resolve(root, rel), "utf8");
}

describe("co-purchase clients", () => {
  it("pickup Pair With reads scores from the order-app API, not the anon RPC", () => {
    const src = read("apps/pickup-native/lib/co-purchase.ts");
    expect(src).toContain("/api/co-purchased-products");
    expect(src).not.toContain("supabase.rpc");
    expect(src).not.toContain("get_co_purchased_products");
  });

  it("tills keep using the POS pairing API rather than a direct RPC", () => {
    const loyalty = read("apps/pos-native/lib/loyalty.ts");
    expect(loyalty).toContain("/api/pos/loyalty/suggest-pairs");

    const posNativeHits = [
      "apps/pos-native/lib/loyalty.ts",
      "apps/pos-native/lib/supabase.ts",
      "apps/pos-native/app/register.tsx",
      "apps/pos-native/app/customer-display.tsx",
    ].map(read);
    for (const src of posNativeHits) {
      expect(src).not.toContain('rpc("get_co_purchased_products"');
      expect(src).not.toContain("supabase.rpc(\"get_co_purchased_products\"");
    }
  });

  it("the POS pairing route refuses to fall back to the anon key", () => {
    const src = read("apps/backoffice/src/app/api/pos/loyalty/suggest-pairs/route.ts");
    expect(src).toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(src).not.toContain("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  });
});
