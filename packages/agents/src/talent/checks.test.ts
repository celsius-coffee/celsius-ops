import { describe, expect, it } from "vitest";
import { certsProposal, leaversProposal, onboardingProposal, probationProposal } from "./checks";

describe("Talent", () => {
  it("T1 lists joiners behind on onboarding, oldest first", () => {
    const p = onboardingProposal("2026-12-21", "2026-12-21", [
      { userId: "a", name: "Aina", joined: "2026-12-15", steps: 14, done: 3 },
      { userId: "b", name: "Badrul", joined: "2026-11-02", steps: 14, done: 0 },
      { userId: "c", name: "Cik", joined: "2026-11-02", steps: 14, done: 14 },
      { userId: "d", name: "Old", joined: "2026-08-01", steps: 14, done: 0 },
    ])!;
    expect(p.summary).toBe("2 new joiners with onboarding not finished, 1 with nothing done");
    expect(p.facts[0]).toBe("Badrul, joined 2 Nov (49 days): 0 of 14 steps done");
    expect(p.attention).toBe("warn");
  });
  it("T2 asks for reviews and missing end dates", () => {
    const p = probationProposal("w", "2026-12-21", [
      { userId: "a", name: "Aina", joined: "2026-06-01", ends: "2026-12-01", reviewed: false },
      { userId: "b", name: "Badrul", joined: "2026-07-01", ends: "2027-01-05", reviewed: false },
      { userId: "c", name: "Cik", joined: "2026-07-01", ends: "2027-03-01", reviewed: false },
      { userId: "d", name: "Dina", joined: "2026-10-01", ends: null, reviewed: false },
      { userId: "e", name: "Ezra", joined: "2026-06-01", ends: "2026-12-10", reviewed: true },
    ])!;
    expect(p.summary).toBe("2 probation reviews due; 1 full-timer with no probation end date");
    expect(p.facts[0]).toContain("Aina: probation ended 1 Dec with no review");
    expect(p.facts[1]).toBe("Badrul: probation ends 5 Jan. Write the review before then");
    expect(p.facts[2]).toBe("No probation end date: Dina (joined 1 Oct)");
  });
  it("T3 and T4", () => {
    expect(leaversProposal("w", "2026-12-21", [{ userId: "a", name: "Aina", deactivatedOn: "2026-11-30" }])!.summary).toBe("1 person switched off with no last day recorded");
    const c = certsProposal("w", "2026-12-21", [
      { id: "1", name: "Typhoid jab", person: "Aina", expires: "2026-12-01" },
      { id: "2", name: "Food handler", person: "Badrul", expires: "2027-01-10" },
      { id: "3", name: "Food handler", person: "Cik", expires: "2027-06-10" },
    ])!;
    expect(c.summary).toBe("1 certificate expired; 1 expiring within 30 days");
    expect(c.facts).toHaveLength(2);
  });
});
