// Today by the moment (ported from Gosamē's Staff app, 23 Dec 2026; Ammar:
// "make it seamless like the ones we have in gosame", then "Put it live, then
// start phase 2"). Today changes with the moment the person is in:
//
//   before   rostered today and not clocked in: the times, the place and Clock in
//   on       clocked in: the time left, when they came in, Clock out
//   after    clocked out today and no later shift today: Thank you and the next shift
//   off      no shift today: Rest well and the next shift
//
// Gosamē also has "break"; Celsius has no break the lead sends, so not here.
// "Today" is the service day, turning over at 5 AM Malaysia time: a closer who
// clocked out at 11:41 PM still reads "Thank you" at 1 AM.
//
// Pure, from what /api/hr/today returns (the open clock-in, the last
// clock-out and the published roster). The screen is app/(ops)/home.

export type Moment = "before" | "on" | "after" | "off";

/** A rostered work shift. Times are wall-clock "HH:MM" (or "HH:MM:SS") in Malaysia. */
export type MomentShift = { date: string; start: string; end: string | null; outletName?: string | null };

export type MomentInput = {
  now: Date;
  /** the open clock-in (ISO), when clocked in */
  clockedInAt: string | null;
  /** the person's published shifts from yesterday on */
  shifts: MomentShift[];
  /** the last clock-out (ISO), when one is known */
  lastOut: string | null;
};

export type TodayMoment = {
  moment: Moment;
  /** the service day (YYYY-MM-DD) */
  day: string;
  /** the shift the moment is about: the one on now, the one to come today, or the one done */
  shift: MomentShift | null;
  /** the next shift after this one */
  next: MomentShift | null;
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const MYT = 8 * HOUR;
const hhmm = (t: string) => t.slice(0, 5);

/** The service day in Malaysia: the date, turning over at 5 AM. */
export function serviceDay(now: Date): string {
  return new Date(now.getTime() + MYT - 5 * HOUR).toISOString().slice(0, 10);
}

/** A shift as instants; an end at or before the start runs past midnight; no end: 8 hours. */
export function shiftSpan(s: Pick<MomentShift, "date" | "start" | "end">): { start: number; end: number } {
  const start = Date.parse(`${s.date}T${hhmm(s.start)}:00+08:00`);
  if (!s.end) return { start, end: start + 8 * HOUR };
  let end = Date.parse(`${s.date}T${hhmm(s.end)}:00+08:00`);
  if (end <= start) end += DAY;
  return { start, end };
}

const valid = (s: MomentShift) => !!s.start && Number.isFinite(Date.parse(`${s.date}T${hhmm(s.start)}:00+08:00`));
const byStart = (a: MomentShift, b: MomentShift) => shiftSpan(a).start - shiftSpan(b).start;

export function momentOf(i: MomentInput): TodayMoment {
  const day = serviceDay(i.now);
  const t = i.now.getTime();
  const work = i.shifts.filter(valid).sort(byStart);
  const todays = work.filter((s) => s.date === day);
  const after = (s: MomentShift | null) => (s ? work.find((w) => shiftSpan(w).start > shiftSpan(s).start) ?? null : work.find((w) => shiftSpan(w).start > t) ?? null);

  // clocked in: the shift the clock-in belongs to (the nearest one), whatever the day
  if (i.clockedInAt) {
    const inAt = Date.parse(i.clockedInAt);
    const near = work
      .map((s) => ({ s, d: Math.abs(shiftSpan(s).start - inAt) }))
      .filter((x) => x.d <= 6 * HOUR)
      .sort((a, b) => a.d - b.d)[0]?.s ?? null;
    return { moment: "on", day, shift: near, next: near ? after(near) : after(null) };
  }

  // a clock-out in today's service day
  const out = i.lastOut && serviceDay(new Date(i.lastOut)) === day ? Date.parse(i.lastOut) : null;
  const later = todays.find((s) => shiftSpan(s).start > (out ?? t) && shiftSpan(s).end > t) ?? null;

  if (later) return { moment: "before", day, shift: later, next: after(later) };

  // rostered today and not yet over, never clocked in: still "before" (late)
  if (out === null) {
    const open = todays.find((s) => shiftSpan(s).end > t) ?? null;
    if (open) return { moment: "before", day, shift: open, next: after(open) };
  }

  if (out !== null) {
    const done = [...todays].reverse().find((s) => shiftSpan(s).start <= out) ?? todays[todays.length - 1] ?? null;
    return { moment: "after", day, shift: done, next: after(done ?? null) };
  }

  return { moment: "off", day, shift: null, next: work.find((s) => shiftSpan(s).start > t) ?? null };
}

// ── words ─────────────────────────────────────────────────────────────────

/** "3:00 PM" from "15:00". */
export function clock12(t: string): string {
  const [h, m] = hhmm(t).split(":").map(Number);
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${ap}`;
}

/** "3:00 PM" from an ISO instant, in Malaysia. */
export function clock12At(iso: string | number): string {
  const d = new Date(typeof iso === "number" ? iso : Date.parse(iso));
  const myt = new Date(d.getTime() + MYT);
  return clock12(`${String(myt.getUTCHours()).padStart(2, "0")}:${String(myt.getUTCMinutes()).padStart(2, "0")}`);
}

/** "3:00 – 11:00 PM" or "9:00 AM – 5:00 PM". */
export function shiftRange(s: Pick<MomentShift, "start" | "end">): string {
  const a = clock12(s.start);
  if (!s.end) return a;
  const b = clock12(s.end);
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}

/** "1 h 5 min", "45 min", "2 h". */
export function duration(ms: number): string {
  const total = Math.max(0, Math.round(ms / MIN));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** "Today", "Tomorrow", "Sat 26 Dec". */
export function dayLabel(date: string, now: Date): string {
  const today = serviceDay(now);
  if (date === today) return "Today";
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  if (date === tomorrow) return "Tomorrow";
  const d = new Date(`${date}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** Before the shift: "Starts in 50 min", or "Started 10 min ago" once it has. */
export function startsLine(s: MomentShift, now: Date): string {
  const d = shiftSpan(s).start - now.getTime();
  if (d > 0) return d > 12 * HOUR ? `Starts ${clock12(s.start)}` : `Starts in ${duration(d)}`;
  return `Started ${duration(-d)} ago`;
}

/** On shift: how much is done (0 to 1) and how long is left. */
export function progressOf(s: MomentShift, now: Date): { done: number; left: number } {
  const { start, end } = shiftSpan(s);
  const t = now.getTime();
  return { done: Math.min(1, Math.max(0, (t - start) / (end - start))), left: Math.max(0, end - t) };
}
