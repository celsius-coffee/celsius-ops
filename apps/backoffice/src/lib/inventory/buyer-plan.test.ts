import { describe, expect, it } from "vitest";
import { onItsWay, planOrders, PREFERRED, type PlanInput, type PlanLine, type PlanPrice } from "./buyer-plan";
import { isBuyerDraft, isBuyerOrder, markEdited } from "./buyer-order-tag";

const now = new Date("2027-01-02T00:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
const line = (o: Partial<PlanLine> = {}): PlanLine => ({
  productId: "oat", outletId: "pj", supplierId: "jg", supplierName: "JG Pacific", packageId: "1l", packSize: 1000,
  unitPrice: 8.95, status: "AWAITING_DELIVERY", createdAt: ago(18), deliveryDate: ago(16), ...o,
});
const price = (o: Partial<PlanPrice> = {}): PlanPrice => ({ supplierId: "jg", supplierName: "JG Pacific", productId: "oat", packageId: "1l", packSize: 1000, price: 9.1, moq: 0, ...o });
const input = (o: Partial<PlanInput> = {}): PlanInput => ({
  now,
  pars: [{ productId: "oat", outletId: "pj", name: "Oatmilk", uom: "ml", parLevel: 60000, reorderPoint: 33699, maxLevel: 72000, avgDailyUsage: 11232, shelfLifeDays: null }],
  stock: new Map([["oat_pj", 6000]]), counted: new Map([["oat_pj", ago(2)]]),
  bought: [line()], open: [line()], prices: [], declined: new Set(), ...o,
});

describe("planOrders", () => {
  it("fills to par in the pack last bought, and says why", () => {
    const [o, ...rest] = planOrders(input());
    expect(rest).toEqual([]);
    expect(o).toMatchObject({ supplierId: "jg", outletId: "pj", total: 483.3 });
    expect(o.lines[0]).toMatchObject({ quantity: 54, packageId: "1l", unitPrice: 8.95, why: "6,000 ml in stock, counted 31 Dec. Reorder at 33,699, fill to 60,000." });
  });
  it("follows a trusted forecast and passes on the Stock controller's doubt", () => {
    const [o] = planOrders(input({ moves: new Map([["pj", 1.1]]), doubts: new Map([["oat_pj", "Stock controller: recount."]]) }));
    expect(o.lines[0]).toMatchObject({ quantity: 60, why: "6,000 ml in stock, counted 31 Dec. Reorder at 37,068.9, fill to 66,000. The Forecaster expects 10% more orders than a usual week. Stock controller: recount." });
    expect(planOrders(input({ stock: new Map([["oat_pj", 32000]]), moves: new Map([["pj", 0.9]]) }))).toEqual([]);
  });
  it("uses the latest supplier bought from, at its listed price", () => {
    const o = planOrders(input({
      bought: [line({ createdAt: ago(40), supplierId: "old" }), line()],
      prices: [price({ moq: 60 }), price({ supplierId: "cheap", price: 5 })],
    }));
    expect(o[0]).toMatchObject({ supplierId: "jg", lines: [{ quantity: 60, unitPrice: 9.1 }] });
  });
  it("leaves out what it can't trust or isn't needed", () => {
    const none = (o: Partial<PlanInput>) => expect(planOrders(input(o))).toEqual([]);
    none({ counted: new Map() });
    none({ counted: new Map([["oat_pj", ago(9)]]) });
    none({ stock: new Map() });
    none({ stock: new Map([["oat_pj", 40000]]) });
    none({ bought: [] });
    none({ bought: [line({ createdAt: ago(91) })] });
    none({ open: [line({ createdAt: ago(1), deliveryDate: ago(-1) })] });
    none({ declined: new Set(["oat_pj"]) });
  });
  it("orders the preferred item without a recent PO, and the fallback only when nobody offers it", () => {
    const [{ use, fallback }] = PREFERRED;
    const par = { ...input().pars[0], parLevel: 4200, reorderPoint: 2082, maxLevel: 5600, avgDailyUsage: 1040 };
    const cream = (o: Partial<PlanInput> = {}) => planOrders(input({
      pars: [{ ...par, productId: use }, { ...par, productId: fallback }],
      stock: new Map([[`${use}_pj`, 0], [`${fallback}_pj`, 0]]), counted: new Map([[`${use}_pj`, ago(2)], [`${fallback}_pj`, ago(2)]]),
      bought: [line({ productId: fallback })], open: [],
      prices: [price({ productId: use, supplierId: "rich", supplierName: "Rich's", packageId: "ctn", packSize: 8400, price: 157.8 }), price({ productId: fallback })], ...o,
    }));
    expect(cream()).toMatchObject([{ supplierId: "rich", supplierName: "Rich's", total: 157.8, lines: [{ productId: use, packageId: "ctn", quantity: 1 }] }]);
    expect(cream({ stock: new Map([[`${use}_pj`, 40000], [`${fallback}_pj`, 0]]) })).toEqual([]);
    expect(cream({ prices: [price({ productId: fallback })] })).toMatchObject([{ supplierId: "jg", lines: [{ productId: fallback }] }]);
  });
  it("suggests one pack when a pack is bigger than the ceiling", () => {
    expect(planOrders(input({ bought: [line({ packSize: 100000 })] }))[0].lines[0].quantity).toBe(1);
  });
  it("keeps outlets apart", () => {
    const i = input();
    const sa = (m: Map<string, unknown>) => new Map([...m, ["oat_sa", [...m.values()][0]]]) as never;
    const two = planOrders({ ...i, pars: [...i.pars, { ...i.pars[0], outletId: "sa" }], stock: sa(i.stock), counted: sa(i.counted), bought: [line(), line({ outletId: "sa" })] });
    expect(two.map((o) => o.outletId)).toEqual(["pj", "sa"]);
  });
});

describe("onItsWay", () => {
  it("counts drafts always, and sent orders until a week past their day", () => {
    expect(onItsWay({ status: "DRAFT", createdAt: ago(60), deliveryDate: null }, now)).toBe(true);
    expect(onItsWay({ status: "SENT", createdAt: ago(20), deliveryDate: ago(6) }, now)).toBe(true);
    expect(onItsWay({ status: "SENT", createdAt: ago(20), deliveryDate: ago(8) }, now)).toBe(false);
    expect(onItsWay({ status: "SENT", createdAt: ago(15), deliveryDate: null }, now)).toBe(false);
  });
});

describe("the Buyer's tag", () => {
  it("turns into a person's once edited, and stays traceable", () => {
    const edited = markEdited("buyer:1");
    expect(isBuyerDraft("buyer:1")).toBe(true);
    expect(isBuyerDraft(edited)).toBe(false);
    expect(isBuyerOrder(edited)).toBe(true);
    expect(isBuyerOrder("6f1c")).toBe(false);
    expect(isBuyerOrder(null)).toBe(false);
  });
});
