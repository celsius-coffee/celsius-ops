import { describe, expect, it } from "vitest";
import { ROLE_KEYS } from "@celsius/agents/src/roles";
import { ROLE_GROUPS, autonomyOf, nextReviewDay, resultOf, reviewStatus, trainingWeek } from "./colony-rules";
import { clusters } from "./colony-math";

const job = (o: Partial<Parameters<typeof autonomyOf>[0][number]> = {}) => ({ level: "L1", ceiling: "L3", items: 10, cleanRuns: 0, window: null, ...o });

describe("next review day", () => {
  it("is the next even-week Monday, across a 53-week year", () => {
    // 28 Dec 2026 is week 53 and 4 Jan 2027 week 1, so the next is week 2
    expect(nextReviewDay(new Date("2026-12-30T02:00:00+08:00"))).toBe("2027-01-11");
    expect(nextReviewDay(new Date("2026-12-22T09:00:00+08:00"))).toBe("2027-01-11");
  });
  it("is today on a review day, in Malaysia time", () => {
    expect(nextReviewDay(new Date("2027-01-11T18:00:00+08:00"))).toBe("2027-01-11");
    expect(nextReviewDay(new Date("2027-01-12T00:10:00+08:00"))).toBe("2027-01-25");
  });
});

describe("training week", () => {
  it("counts from the day it was born", () => {
    expect(trainingWeek("2026-12-23", new Date("2026-12-23T08:00:00+08:00"))).toBe(1);
    expect(trainingWeek("2026-12-23", new Date("2026-12-29T23:59:00+08:00"))).toBe(1);
    expect(trainingWeek("2026-12-23", new Date("2026-12-30T00:00:00+08:00"))).toBe(2);
  });
});

describe("the rubric", () => {
  it("stays in its level's band until a promotion", () => {
    expect(autonomyOf([])).toBe(0);
    expect(autonomyOf([job()])).toBe(25);
    expect(autonomyOf([job({ window: 14, cleanRuns: 500 })])).toBeLessThan(50);
    expect(autonomyOf([job({ level: "L3" })])).toBe(99);
  });
  it("weights jobs by their work", () => {
    expect(autonomyOf([job({ level: "L2", items: 1 }), job({ items: 99 })])).toBe(25);
  });
  it("scores clean runs and kept work; no runs is no score", () => {
    expect(resultOf({ runs: 0, ok: 0, scored: 0, material: 0 })).toBeNull();
    expect(resultOf({ runs: 4, ok: 3, scored: 0, material: 0 })).toBe(75);
    expect(resultOf({ runs: 4, ok: 4, scored: 10, material: 5 })).toBe(50);
  });
  it("groups agents at nearly the same spot", () => {
    const g = clusters([{ result: 100, autonomy: 25 }, { result: 98, autonomy: 27 }, { result: 50, autonomy: 25 }]);
    expect(g.map((c) => c.agents.length)).toEqual([2, 1]);
    expect(Math.max(...g.map((c) => c.x))).toBeLessThanOrEqual(97);
  });
});

describe("review card status", () => {
  it("says what became of it", () => {
    expect(reviewStatus("open", null, true).words).toBe("Waiting for you");
    expect(reviewStatus("decided", "approve", true).words).toBe("Approved");
    expect(reviewStatus("decided", "handled", true).words).toBe("Held");
    expect(reviewStatus("decided", "handled", false).words).toBe("Seen");
    expect(reviewStatus("expired", null, false).words).toBe("Not answered");
  });
});

describe("team map", () => {
  it("holds every role but the Agents Leader exactly once", () => {
    expect(ROLE_GROUPS.flatMap((g) => g.roles).sort()).toEqual(ROLE_KEYS.filter((k) => k !== "agents-leader").sort());
  });
});
