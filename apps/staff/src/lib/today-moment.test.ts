import { describe, expect, it } from "vitest";
import { clock12, clock12At, dayLabel, duration, momentOf, progressOf, serviceDay, shiftRange, startsLine } from "./today-moment";

// Times below are UTC; Malaysia is UTC+8.
const at = (iso: string) => new Date(iso);
const sat = { date: "2026-12-26", start: "15:00", end: "23:00" }; // 07:00Z – 15:00Z
const sun = { date: "2026-12-27", start: "07:00", end: "15:00" }; // 26 Dec 23:00Z – 27 Dec 07:00Z

describe("Today by the moment", () => {
  it("turns the day over at 5 AM Malaysia time", () => {
    expect(serviceDay(at("2026-12-26T20:59:00Z"))).toBe("2026-12-26"); // 4:59 AM 27 Dec
    expect(serviceDay(at("2026-12-26T21:00:00Z"))).toBe("2026-12-27"); // 5:00 AM 27 Dec
  });

  it("is before the shift when rostered today and not clocked in", () => {
    const m = momentOf({ now: at("2026-12-26T06:10:00Z"), clockedInAt: null, shifts: [sat, sun], lastOut: null });
    expect(m.moment).toBe("before");
    expect(m.shift).toEqual(sat);
    expect(m.next).toEqual(sun);
    // late and still not in: still before, the card says how late
    expect(momentOf({ now: at("2026-12-26T07:20:00Z"), clockedInAt: null, shifts: [sat], lastOut: null }).moment).toBe("before");
  });

  it("is on shift once clocked in, even past midnight", () => {
    const m = momentOf({ now: at("2026-12-26T16:30:00Z"), clockedInAt: "2026-12-26T06:55:00Z", shifts: [sat, sun], lastOut: null });
    expect(m.moment).toBe("on");
    expect(m.shift).toEqual(sat);
    expect(m.next).toEqual(sun);
  });

  it("is after the shift once clocked out, until 5 AM", () => {
    const m = momentOf({ now: at("2026-12-26T17:00:00Z"), clockedInAt: null, shifts: [sat, sun], lastOut: "2026-12-26T15:05:00Z" });
    expect(m.moment).toBe("after");
    expect(m.shift).toEqual(sat);
    expect(m.next).toEqual(sun);
  });

  it("goes back to before when a second shift is still to come today", () => {
    const morning = { date: "2026-12-26", start: "08:00", end: "12:00" };
    const evening = { date: "2026-12-26", start: "18:00", end: "22:00" };
    const m = momentOf({ now: at("2026-12-26T05:00:00Z"), clockedInAt: null, shifts: [morning, evening], lastOut: "2026-12-26T04:02:00Z" });
    expect(m.moment).toBe("before");
    expect(m.shift).toEqual(evening);
  });

  it("is a day off with no shift today", () => {
    const m = momentOf({ now: at("2026-12-25T04:00:00Z"), clockedInAt: null, shifts: [sat], lastOut: null });
    expect(m.moment).toBe("off");
    expect(m.next).toEqual(sat);
  });

  it("is a day off once today's shift is over without a clock-in", () => {
    expect(momentOf({ now: at("2026-12-26T16:00:00Z"), clockedInAt: null, shifts: [sat], lastOut: null }).moment).toBe("off");
  });
});

describe("words", () => {
  it("writes 12-hour times and ranges", () => {
    expect(clock12("15:00")).toBe("3:00 PM");
    expect(clock12("00:30:00")).toBe("12:30 AM");
    expect(clock12("12:00")).toBe("12:00 PM");
    expect(shiftRange(sat)).toBe("3:00 – 11:00 PM");
    expect(shiftRange({ start: "09:00", end: "17:00" })).toBe("9:00 AM – 5:00 PM");
    expect(clock12At("2026-12-26T07:26:00Z")).toBe("3:26 PM");
  });

  it("writes durations, days and the start line", () => {
    expect(duration(45 * 60_000)).toBe("45 min");
    expect(duration(125 * 60_000)).toBe("2 h 5 min");
    expect(duration(120 * 60_000)).toBe("2 h");
    const now = at("2026-12-26T06:10:00Z");
    expect(dayLabel("2026-12-26", now)).toBe("Today");
    expect(dayLabel("2026-12-27", now)).toBe("Tomorrow");
    expect(dayLabel("2026-12-29", now)).toBe("Tue 29 Dec");
    expect(startsLine(sat, now)).toBe("Starts in 50 min");
    expect(startsLine(sat, at("2026-12-26T07:10:00Z"))).toBe("Started 10 min ago");
  });

  it("measures the shift's progress", () => {
    const p = progressOf(sat, at("2026-12-26T11:00:00Z"));
    expect(p.done).toBe(0.5);
    expect(duration(p.left)).toBe("4 h");
  });
});
