import { describe, expect, it } from "vitest";
import { attendanceDay, attendanceProposal, labourProposal, nextWeekProposal, undecidedProposal } from "./checks";
import { nextMonday } from "./jobs";

describe("Roster", () => {
  it("R1 names outlets with no roster and drafts not published", () => {
    expect(nextMonday("2026-12-24")).toBe("2026-12-28");
    expect(nextMonday("2026-12-28")).toBe("2027-01-04");
    const p = nextWeekProposal("2026-12-28", "2026-12-24", [
      { outletId: "1", outlet: "CC001", status: "missing", shifts: 0 },
      { outletId: "2", outlet: "CC002", status: "draft", shifts: 40 },
      { outletId: "3", outlet: "CC003", status: "published", shifts: 38 },
    ])!;
    expect(p.summary).toBe("2 outlets with no published roster for next week");
    expect(p.facts[0]).toContain("No roster yet: CC001");
    expect(p.facts[1]).toBe("CC002: drafted (40 shifts), not published");
    expect(nextWeekProposal("2026-12-28", "2026-12-24", [{ outletId: "3", outlet: "CC003", status: "published", shifts: 1 }])).toBeNull();
  });
  it("R2 finds no-shows, late, no-shift and system-closed, leave excused", () => {
    const shift = (userId: string, name: string, start: string) => ({ userId, name, outletId: "o", outlet: "CC002", start });
    const log = (userId: string, name: string, clockIn: string, systemClosed = false) => ({ userId, name, outletId: "o", outlet: "CC002", clockIn, systemClosed });
    const days = attendanceDay(
      [shift("a", "Aina", "2026-12-22T00:00:00Z"), shift("b", "Bad", "2026-12-22T00:00:00Z"), shift("c", "Cuti", "2026-12-22T00:00:00Z"), shift("d", "Danial", "2026-12-22T01:00:00Z")],
      [log("a", "Aina", "2026-12-22T00:25:00Z"), log("d", "Danial", "2026-12-22T01:05:00Z", true), log("e", "Extra", "2026-12-22T02:00:00Z")],
      new Set(["c"]),
    );
    expect(days[0]).toMatchObject({ shifts: 4, noShows: ["Bad"], late: [{ name: "Aina", minutes: 25 }], noShift: ["Extra"], systemClosed: ["Danial"] });
    const p = attendanceProposal("2026-12-22", days)!;
    expect(p.summary).toBe("1 no-show, 1 late over 10 min");
    expect(p.facts).toHaveLength(4);
  });
  it("R3 sums clock-ins and overtime waiting", () => {
    const p = undecidedProposal("2026-12-21", "2026-12-21", [{ outlet: "CC001", logs: 12, oldest: "2026-11-30" }], [{ name: "Aina", hours: 6.5, days: 3 }])!;
    expect(p.summary).toBe("12 clock-ins not approved; 6.5 h of overtime waiting");
    expect(undecidedProposal("w", "2026-12-21", [], [])).toBeNull();
  });
  it("R4 flags an outlet well above its usual hours per RM 1,000", () => {
    const p = labourProposal("2026-12-15", "week of 15 Dec", [
      { outlet: "CC003", hours: 300, sales: 10_000, medianPer1k: 21 },
      { outlet: "CC001", hours: 400, sales: 25_000, medianPer1k: 16 },
    ])!;
    expect(p.summary).toBe("1 outlet used more hours per RM 1,000 of sales than usual");
    expect(p.facts[0]).toBe("CC003: 300 h for RM 10,000 of sales, 30 h per RM 1,000 (usual 21)");
  });
});
