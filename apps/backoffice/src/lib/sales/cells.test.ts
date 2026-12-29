import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";

const seen = vi.hoisted(() => [] as { text: string }[]);
vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: async (s: TemplateStringsArray, ...v: Prisma.Sql[]) => {
      const { Prisma } = await import("@prisma/client");
      seen.push({ text: Prisma.sql(s, ...v).sql.replace(/\s+/g, " ") });
      return [];
    },
  },
}));
import { salesCells, type SalesOutlet } from "./cells";

// Which orders count is checked against the database when the rules change
// (30 Dec 2026: 28 Dec, 10 Jun and 10 Jan 2026 matched unified-sales.ts to the
// sen); this pins those rules in the query.
const outlet: SalesOutlet = { id: "o", name: "O", loyaltyOutletId: "outlet-o", pickupStoreId: "o", posNativeCutoverAt: new Date("2026-06-07T16:00:00Z") };
beforeEach(() => { seen.length = 0; });

describe("the sales query", () => {
  it("counts finished POS orders after the switch and paid app orders, one row per hour", async () => {
    await salesCells([outlet], "2026-12-28", "2026-12-28");
    const [{ text }] = seen;
    for (const rule of ["p.status = 'completed'", "p.refund_of_order_id IS NULL", "p.created_at >= o.cut", "r.status IN (", "GROUP BY 1, 2, 3, 4, 5"]) expect(text).toContain(rule);
    expect(text).not.toContain("storehub_sales");
  });
  it("reads the old tills only for dates before the switch, each once", async () => {
    await salesCells([outlet], "2026-06-01", "2026-06-30");
    const [{ text }] = seen;
    for (const rule of ["h.transaction_time < o.hubbo", "s.transaction_time >= o.hubbo", "s.status <> 'paymentCancelled'", "s.transaction_time < o.cut OR s.channel ~* 'grab|panda|shopee|beep|deliver'"]) expect(text).toContain(rule);
  });
  it("asks nothing for no outlets", async () => {
    expect(await salesCells([], "2026-12-28", "2026-12-28")).toEqual([]);
    expect(seen).toHaveLength(0);
  });
});
