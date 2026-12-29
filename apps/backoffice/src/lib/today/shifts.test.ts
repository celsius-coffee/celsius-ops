import { describe, expect, it } from "vitest";
import { crewOf, shiftsToday, type ClockRow, type RosterRow } from "./shifts";

const day = "2026-12-30";
const t = (hm: string) => `${day}T${hm}:00+08:00`;
const row = (userId: string, start: string, end: string, o: Partial<RosterRow> = {}): RosterRow => ({ userId, outletId: "a", start, end, role: null, ...o });
const clock = (userId: string, at: string, out: string | null = null, outletId = "a"): ClockRow => ({ userId, outletId, clockIn: new Date(t(at)).toISOString(), clockOut: out && new Date(t(out)).toISOString(), photo: null });
const run = (roster: RosterRow[], clocks: ClockRow[], now = "12:00", leave: string[] = []) =>
  shiftsToday({ day, now: new Date(t(now)), outlets: [{ id: "a", name: "A" }, { id: "b", name: "B" }], roster, clocks, leave: new Set(leave), names: new Map(), positions: new Map(), photos: new Map() });

describe("shifts today, by outlet", () => {
  it("says who is working, late, missing, still to come and finished", () => {
    const [a] = run(
      [row("on", "08:00", "16:00"), row("late", "08:00", "16:00"), row("gone", "08:00", "16:00"), row("next", "15:00", "23:30"), row("done", "08:00", "11:00")],
      [clock("on", "07:55"), clock("late", "09:30"), clock("done", "08:00", "11:00")],
    );
    expect(Object.fromEntries(a.people.map((p) => [p.userId, p.state]))).toEqual({ gone: "missing", late: "late", on: "working", next: "later", done: "done" });
    expect(a.people[0].userId).toBe("gone"); // what needs a call comes first
  });
  it("a shift past its end with no clock-in is absent", () => {
    expect(run([row("x", "08:00", "11:00")], [])[0].people[0].state).toBe("absent");
  });
  it("a finished day has nobody still working, even if they forgot to clock out", () => {
    const nextNoon = new Date(new Date(t("12:00")).getTime() + 86_400_000);
    const out = shiftsToday({ day, now: nextNoon, outlets: [{ id: "a", name: "A" }], roster: [row("x", "07:30", "15:30"), row("y", "15:30", "23:30")], clocks: [clock("x", "07:30")], leave: new Set(), names: new Map(), positions: new Map(), photos: new Map() });
    expect(out[0].people.map((p) => p.state)).toEqual(["done", "absent"]);
  });
  it("rest days and leave are named apart, and someone helping out shows where they clocked in", () => {
    const out = run([row("rest", "00:00", "00:00"), row("away", "08:00", "16:00")], [clock("help", "09:00", null, "b")], "12:00", ["away"]);
    expect(out[0].people).toEqual([]);
    expect([out[0].resting.length, out[0].leave.length]).toEqual([1, 1]);
    expect(out[1].people[0].state).toBe("working");
  });
  it("reads the crew from the position", () => {
    expect([crewOf("PT Barista"), crewOf("Shift Supervisor"), crewOf("Kitchen Crew"), crewOf(null)]).toEqual(["Part-timer", "Supervisor", "Kitchen", "Other"]);
  });
});
