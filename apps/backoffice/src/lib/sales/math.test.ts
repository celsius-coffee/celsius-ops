import { describe, expect, it } from "vitest";
import { dayLine, group, heading, likeForLike, nextWeek, pickDay, salesPeriod, todayRef, whyChanged, weeks, type Channel, type SalesCell } from "./math";

const cell = (o: Partial<SalesCell> = {}): SalesCell =>
  ({ outletId: "a", day: "2026-12-28", hour: 10, channel: "pos" as Channel, early: true, orders: 1, sales: 10, items: 1, memberOrders: 0, memberSales: 0, timed: 0, fast: 0, ...o });

describe("Today's sums", () => {
  it("compares with the same weekday", () => {
    expect(todayRef("week", "2026-12-30")).toEqual({ days: ["2026-12-23"], label: "Last Wednesday", short: "Last Wed" });
    expect(todayRef("average", "2026-12-30").days).toEqual(["2026-12-23", "2026-12-16", "2026-12-09", "2026-12-02"]);
  });
  it("opens on yesterday until the outlets open, unless a day is picked", () => {
    expect([pickDay("", 2), pickDay(null, 7), pickDay("yesterday", 15), pickDay("today", 2)]).toEqual(["yesterday", "today", "yesterday", "today"]);
  });
  it("names a finished day's reference by date", () => {
    expect(todayRef("week", "2026-12-29", true)).toEqual({ days: ["2026-12-22"], label: "Tuesday, 22 Dec", short: "22 Dec" });
    expect(todayRef("yesterday", "2026-12-29", true).days).toEqual(["2026-12-28"]);
  });
  it("adds up hour by hour and stops at now; the reference runs to closing", () => {
    const l = dayLine([cell({ hour: 6 }), cell({ hour: 9 })], [cell({ hour: 8, sales: 40 })], 2, 9);
    expect(l.now).toEqual([10, 10, 20]);
    expect(l.before).toHaveLength(17);
    expect(l.before[16]).toBe(20);
  });
  it("says where today is heading only once there is enough to go on", () => {
    expect(heading(60, 50, 100)).toBe(120);
    expect(heading(5, 5, 100)).toBeNull();
    expect(heading(0, 50, 100)).toBeNull();
  });
});

describe("Sales periods", () => {
  it("a month so far is read against the same days of the month before", () => {
    const p = salesPeriod("month", "2026-12-30");
    expect([p.cur, p.prev, p.live]).toEqual([{ from: "2026-12-01", to: "2026-12-30" }, { from: "2026-11-01", to: "2026-11-30" }, true]);
    expect(salesPeriod("month", "2026-12-10").prev.to).toBe("2026-11-10");
    expect(salesPeriod("lastmonth", "2026-12-30").prev).toEqual({ from: "2026-10-01", to: "2026-10-31" });
  });
  it("custom dates can be picked backwards and never run past today", () => {
    expect(salesPeriod("custom", "2026-12-30", { from: "2027-01-05", to: "2026-12-28" }).cur).toEqual({ from: "2026-12-28", to: "2026-12-30" });
  });
  it("a part day is compared with the same part of the last day before", () => {
    const p = salesPeriod("last7", "2026-12-30");
    const cells = [cell({ day: p.prev.to, early: false }), cell({ day: p.prev.to }), cell({ day: p.prev.from, early: false })];
    expect(likeForLike(cells, p)).toHaveLength(2);
    expect(likeForLike(cells, { ...p, live: false })).toHaveLength(3);
  });
});

describe("Sales analysis", () => {
  const r = { from: "2026-12-28", to: "2026-12-29" };
  it("groups without losing a ringgit, and the reasons add up to the change", () => {
    const now = group([cell(), cell({ channel: "qr", sales: 25, orders: 2, hour: 11 }), cell({ day: "2026-12-29", outletId: "b" })], r, ["a", "b"]);
    const before = group([cell({ sales: 20, orders: 2 })], r, ["a", "b"]);
    for (const by of [now.byDay, now.byHour, now.byChannel, now.byOutlet]) expect(by.reduce((s, p) => s + p.sales, 0)).toBe(45);
    expect(now.openHours).toBe(3);
    expect(now.heat[0][10]).toBe(10); // Monday 28 Dec
    expect(whyChanged(now, before).reduce((s, x) => s + x.amount, 0)).toBeCloseTo(25);
  });
  it("weeks and the week ahead use whole days, newest counted most", () => {
    const t = [7, 14, 21, 28].map((n, i) => ({ day: new Date(Date.UTC(2026, 11, 31 - n)).toISOString().slice(0, 10), outletId: "a", sales: [100, 80, 60, 40][i], orders: 1 }));
    expect(nextWeek(t, "2026-12-30")[0]).toEqual({ day: "2026-12-31", sales: 80 });
    expect(weeks(t, "2026-12-30", 2).map((w) => w.sales)).toEqual([80, 100]);
  });
});
