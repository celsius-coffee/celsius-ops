import { describe, expect, it } from "vitest";
import { LINKS, countDoubt, moveOf, moveWords, slowService, shortByOrder, trustOf, trustedForecast, type Score } from "./links";
import { ROLES } from "./roles";
import { briefProposal } from "./analyst/brief";
import { prepLines, prepProposal, verifyPrep } from "./kitchen-planner/prep";
import { hintFacts, nextWeekProposal } from "./roster/checks";
import { badReviewsProposal } from "./reputation/checks";
import { openProposal } from "./payables/checks";

const days = (n: number, o: Partial<Score> = {}): Score[] => Array.from({ length: n }, () => ({ actual: 100, forecast: 95, baseline: 90, inRange: true, ...o }));
/** a database that answers each query in turn */
const db = (...answers: unknown[]) => ({ $queryRaw: async () => { const a = answers.shift(); if (a instanceof Error) throw a; return a ?? []; } }) as never;
const now = new Date("2027-01-16T23:00:00Z"); // 7 AM on 17 Jan
const score = (outlet_id: string, n: number, forecast: number) => Array.from({ length: n }, () => ({ outlet_id, actual: 100, forecast, baseline: 90, in_range: true }));

describe("links", () => {
  it("only names agents that are born", () => {
    for (const l of LINKS) for (const k of [l.from, l.to]) expect(ROLES.find((r) => r.key === k)?.birth, k).toBeTruthy();
  });
  it("trusts a forecast only with 14 scored days, a smaller miss than last week's, and honest ranges", () => {
    expect(trustOf(days(14))).toEqual({ ok: true, days: 14, missPct: 5, lastWeekMissPct: 10 });
    expect(trustOf(days(13)).ok).toBe(false);
    expect(trustOf(days(14, { forecast: 90 })).ok).toBe(false);
    expect(trustOf(days(14, { inRange: false })).ok).toBe(false);
    expect(trustOf(days(20, { baseline: null }))).toMatchObject({ ok: false, days: 0 });
    expect(trustOf([])).toMatchObject({ ok: false, missPct: null });
  });
  it("gives no numbers when no outlet has earned it, or the forecast can't be read", async () => {
    expect((await trustedForecast(db(score("a", 14, 80)), 1, now)).size).toBe(0);
    expect((await trustedForecast(db(new Error("no table")), 1, now)).size).toBe(0);
    const f = await trustedForecast(db([...score("a", 14, 95), ...score("b", 5, 95)], [{ outlet_id: "a", day: "2027-01-17", orders: 120 }]), 1, now);
    expect([...f]).toEqual([["a", [{ date: "2027-01-17", orders: 120 }]]]);
  });
  it("moves a plan by 30% at most", () => {
    expect([moveOf(112, 100), moveOf(300, 100), moveOf(10, 100), moveOf(0, 100), moveOf(100, 0)]).toEqual([1.12, 1.3, 0.7, 1, 1]);
    expect([moveWords(1.12), moveWords(0.9), moveWords(0.9, "less")]).toEqual(["12% more", "10% fewer", "10% less"]);
  });
  it("reads what other agents found, and nothing when they said nothing", async () => {
    const card = (payload: unknown) => [{ key: "k", agent: "x", job: "y", outlet_id: null, level: "L1", status: "open", body: {}, payload, issues: [], expires_at: null }];
    expect([...(await slowService(db(card({ slow: ["Shah Alam:QR table", "Shah Alam:app pickup"] })), now))]).toEqual([["Shah Alam", ["QR table", "app pickup"]]]);
    expect((await slowService(db([]), now)).size).toBe(0);
    expect((await slowService(db(new Error("down")), now)).size).toBe(0);
    expect((await shortByOrder(db(card({ orderNumber: "CC-1", shortRm: 60 })), now)).get("CC-1")).toBe(60);
  });
  it("doubts a count that reads low or looks like a unit slip, not one that reads high", () => {
    const p = { slips: ["a"], gaps: [{ productId: "b", gap: -1200 }, { productId: "c", gap: 50 }] };
    expect(countDoubt(p, "a")).toContain("unit slip");
    expect(countDoubt(p, "b")).toContain("1,200 more");
    expect(countDoubt(p, "c")).toBeNull();
    expect(countDoubt(undefined, "a")).toBeNull();
  });
  it("puts them on the cards, and leaves a card as it was without them", () => {
    const lines = prepLines([{ productId: "s", name: "Sambal", baseUom: "g", yieldQty: 250, yieldUom: "g", minutes: null }], new Map([["s", 600 * 1.1]]));
    const prep = prepProposal("o", "CC001", "2027-01-17", lines, 4, { orders: 132.4, move: 1.1 })!;
    expect(prep.summary).toBe("1 items, from a usual Sunday (4 of the last 4), 10% more");
    expect(prep.facts[0]).toBe("The Forecaster expects 132 orders today, so amounts are 10% more than usual");
    expect(verifyPrep(prep)).toEqual([]);

    const o = { outlet: "CC001", sales: 4600, orders: 115, usualSales: 4000, usualOrders: 100 };
    expect(briefProposal("2027-01-16", "2027-01-17", [{ ...o, expectedToday: 132.4 }], []).facts).toContain("Expected today (Forecaster): CC001 132 orders");
    expect(briefProposal("2027-01-16", "2027-01-17", [o], []).facts).toHaveLength(1);

    const roster = { outletId: "1", outlet: "CC001", status: "draft" as const, shifts: 40 };
    const expected = new Map([["1", [{ date: "2027-01-17", orders: 300 }, { date: "2027-01-18", orders: 90 }, { date: "2027-01-19", orders: 140 }, { date: "2027-01-20", orders: 100 }]]]);
    expect(hintFacts("2027-01-18", [roster], { slow: new Map([["CC001", ["QR table"]]]), expected })).toEqual([
      "Floor planner: half or more of these orders took over 10 min last week, so check peak cover: CC001 (QR table)",
      "Forecaster, busiest day it can see so far: CC001 Tuesday (140 orders)",
    ]);
    expect(nextWeekProposal("2027-01-18", "2027-01-14", [roster])!.facts).toHaveLength(2);

    const review = { id: "r", outlet: "CC001", reviewer: null, rating: 2, comment: "slow", drafted: "2027-01-16" };
    expect(badReviewsProposal("2027-01-17", [review], new Map([["CC001", ["QR table"]], ["CC002", ["dine-in"]]]))!.facts).toHaveLength(2);
    expect(badReviewsProposal("2027-01-17", [review])!.facts).toHaveLength(1);

    const bill = { id: "b", number: "77", supplier: "JG", outlet: "CC001", amount: 500, issued: "2027-01-10", due: null, bankLinked: false, received: true };
    expect(openProposal("w", "2027-01-17", [{ ...bill, shortRm: 60 }])!.facts[0]).toContain("the Buyer found RM 60.00 of it never arrived");
    expect(openProposal("w", "2027-01-17", [{ ...bill, shortRm: 60, bankLinked: true }])!.facts.join()).not.toContain("never arrived");
  });
});
