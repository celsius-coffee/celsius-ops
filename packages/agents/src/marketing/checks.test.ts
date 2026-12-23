import { describe, expect, it } from "vitest";
import { adsDayProposal, adsWeekProposal, rankProposal, smsDayProposal, smsWeekProposal } from "./checks";

describe("Marketing checks", () => {
  it("M1 says nothing on a normal day and calls out a refusing provider", () => {
    expect(smsDayProposal("2026-12-23", "smsniaga", [{ loop: "winback", sent: 270, failed: 2, waiting: 0, capped: 0, firstError: null }], [])).toBeNull();
    const p = smsDayProposal("2026-12-10", "sms123", [{ loop: "winback", sent: 0, failed: 240, waiting: 0, capped: 3, firstError: "content not whitelisted" }], ["beans_idle"])!;
    expect(p.attention).toBe("danger");
    expect(p.title).toBe("100% of today's texts were refused");
    expect(p.summary).toContain("sms123");
    expect(p.facts).toContain("Paused: beans_idle");
  });

  it("M2 names a loop that brings back no more than not texting", () => {
    const p = smsWeekProposal("2026-12-14", "week of 14 Dec", [
      { loop: "winback", rounds: 4, texted: 4000, textedBack: 240, holdout: 1000, holdoutBack: 40, revenue: 5000 },
      { loop: "welcome", rounds: 4, texted: 2000, textedBack: 100, holdout: 500, holdoutBack: 26, revenue: 900 },
    ])!;
    expect(p.summary).toBe("welcome brought back no more customers than not texting; about RM 200 spent on them");
    expect(p.facts[0]).toBe("winback: 6% came back when texted against 4% not texted, +2 per 100; 4000 texts, at least RM 400, RM 5 per extra customer");
  });

  it("M3 compares rank month on month", () => {
    const p = rankProposal("2026-11", "November",
      [{ outlet: "Shah Alam", keyword: "cafe shah alam", avgRank: 13, found: 30, total: 100 }],
      [{ outlet: "Shah Alam", keyword: "cafe shah alam", avgRank: 10, found: 45, total: 100 }])!;
    expect(p.agent).toBe("growth");
    expect(p.summary).toBe("Rank slipped at Shah Alam");
    expect(p.facts[0]).toBe("Shah Alam: average rank 13 where found, seen on 30% of the map (month before 10, 45%)");
  });

  it("M4 calls out a live campaign that showed nowhere and a budget nobody approved", () => {
    expect(adsDayProposal("2026-12-22", [{ campaign: "Putrajaya", enabled: true, costRm: 160, impressions: 900, usualRm: 150 }], [], 5)).toBeNull();
    const p = adsDayProposal("2026-10-07", [{ campaign: "Putrajaya", enabled: true, costRm: 0, impressions: 0, usualRm: 150 }],
      [{ campaign: "Tamarind", fromRm: 50, toRm: 30, by: null, status: "applied" }], 4)!;
    expect(p.attention).toBe("danger");
    expect(p.summary).toBe("1 live campaign showed nowhere; 1 budget changed. RM 0 spent");
    expect(p.facts[1]).toBe("Tamarind: daily budget RM 50 → RM 30, by the autopilot, with nobody asked");
  });

  it("M5 lists the week and bills not marked paid", () => {
    const p = adsWeekProposal("2026-12-14", "week of 14 Dec",
      [{ campaign: "Putrajaya", costRm: 1100, clicks: 900, conversions: 20, prevCostRm: 1000, prevConversions: 30 }],
      [{ month: "Nov 2026", totalRm: 2216, paid: false }, { month: "Oct 2026", totalRm: 1500, paid: true }])!;
    expect(p.summary).toBe("RM 1,100 spent (RM 1,000 the week before); cost per conversion up 30% or more on Putrajaya; 1 month of Google bills not marked paid");
    expect(p.facts.at(-1)).toBe("Bill for Nov 2026: RM 2,216, not marked paid");
  });
});
