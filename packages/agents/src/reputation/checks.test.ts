import { describe, expect, it } from "vitest";
import { badReviewsProposal, rankProposal, weekProposal } from "./checks";

describe("Reputation", () => {
  it("RP1 lists bad reviews with no reply, worst first", () => {
    const p = badReviewsProposal("2026-12-23", [
      { id: "a", outlet: "CC002", reviewer: "Ali", rating: 3, comment: "Slow", drafted: "2026-12-22" },
      { id: "b", outlet: "CC003", reviewer: null, rating: 1, comment: "Cold food", drafted: "2026-12-01" },
    ])!;
    expect(p.summary).toBe("2 bad reviews (1 to 3 stars) with a reply drafted and not posted, 1 older than 2 days");
    expect(p.facts[0]).toBe('CC003, 1★, 1 Dec: "Cold food"');
  });
  it("RP2 counts new reviews and flags a one-day drop", () => {
    const p = weekProposal("2026-12-14", "week of 14 Dec", [{
      outlet: "CC001", complaints: ["wifi drops"],
      snaps: [
        { day: "2026-12-13", count: 1400, rating: 4.7, responded: 40, fetched: 50 },
        { day: "2026-12-14", count: 1403, rating: 4.7, responded: 40, fetched: 50 },
        { day: "2026-12-15", count: 1380, rating: 4.6, responded: 43, fetched: 50 },
      ],
    }])!;
    expect(p.facts[0]).toBe("CC001: 4.6★ (4.7 a week before), 3 new reviews, 1,380 in all, 86% of recent reviews answered");
    expect(p.facts[1]).toContain("fell by 23 on 15 Dec");
    expect(p.summary).toBe("Rating down at CC001; 1 day the review count fell");
  });
  it("RP3 compares rank month on month", () => {
    const p = rankProposal("2026-11", "November",
      [{ outlet: "CC003", keyword: "cafe", avgRank: 13, found: 30, total: 100 }],
      [{ outlet: "CC003", keyword: "cafe", avgRank: 10, found: 45, total: 100 }])!;
    expect(p.summary).toBe("Rank slipped at CC003");
    expect(p.facts[0]).toBe("CC003: average rank 13 where found, seen on 30% of the map (last month 10, 45%)");
  });
});
