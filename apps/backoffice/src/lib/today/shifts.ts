// Shifts today, by outlet: who is working, late, still to come, finished,
// resting or on leave. Pure: app/api/today/route.ts reads the roster and the
// clock-ins and hands them over.
import { GRACE_PERIOD_MINUTES } from "@/lib/hr/constants";
import { computeLateMinutes, mytInstant } from "@/lib/hr/hours";

export type ShiftState = "working" | "late" | "missing" | "later" | "done" | "absent";
export type Crew = "Supervisor" | "Barista" | "Kitchen" | "Part-timer" | "Other";
export type ShiftPerson = {
  userId: string; name: string; crew: Crew; photo: string | null;
  state: ShiftState; start: string | null; end: string | null; clockIn: string | null; clockOut: string | null;
  lateMinutes: number;
  /** share of the shift done, 0 to 100 */
  done: number;
};
export type ShiftOutlet = { outletId: string; name: string; people: ShiftPerson[]; resting: string[]; leave: string[] };

export type RosterRow = { userId: string; outletId: string; start: string; end: string | null; role: string | null };
export type ClockRow = { userId: string; outletId: string; clockIn: string; clockOut: string | null; photo: string | null };

export function crewOf(position: string | null | undefined): Crew {
  const p = (position ?? "").toLowerCase();
  if (/^pt\b|part/.test(p)) return "Part-timer";
  if (/supervisor|lead|manager/.test(p)) return "Supervisor";
  if (/kitchen/.test(p)) return "Kitchen";
  if (/barista/.test(p)) return "Barista";
  return "Other";
}

/** A rest day is saved as a shift with no length. */
export const isRest = (r: Pick<RosterRow, "start" | "end" | "role">) =>
  (r.role ?? "").trim().toLowerCase().startsWith("rest") || (!!r.end && r.start.slice(0, 5) === r.end.slice(0, 5));

const ORDER: Record<ShiftState, number> = { missing: 0, late: 1, working: 2, later: 3, done: 4, absent: 5 };

export function shiftsToday({ day, now, outlets, roster, clocks, leave, names, positions, photos }: {
  day: string; now: Date; outlets: { id: string; name: string }[]; roster: RosterRow[]; clocks: ClockRow[]; leave: Set<string>;
  names: Map<string, string>; positions: Map<string, string | null>; photos: Map<string, string>;
}): ShiftOutlet[] {
  const clock = new Map<string, ClockRow>();
  for (const c of [...clocks].sort((a, b) => a.clockIn.localeCompare(b.clockIn))) if (!clock.has(c.userId)) clock.set(c.userId, c);
  const shift = new Map<string, RosterRow>();
  for (const r of [...roster].sort((a, b) => a.start.localeCompare(b.start))) if (!isRest(r) && !shift.has(r.userId)) shift.set(r.userId, r);
  const dayOver = now.getTime() > Date.parse(`${day}T00:00:00+08:00`) + 30 * 3_600_000; // 6 AM the next morning
  const name = (id: string) => names.get(id) ?? "Someone";

  const person = (userId: string): ShiftPerson => {
    const s = shift.get(userId), c = clock.get(userId);
    const from = s ? mytInstant(day, s.start) : null;
    let to = s?.end ? mytInstant(day, s.end) : null;
    if (from && to && to <= from) to = new Date(to.getTime() + 86_400_000); // ends after midnight
    const lateMinutes = s && c ? Math.max(0, computeLateMinutes(c.clockIn, s.start, day)) : 0;
    const late = lateMinutes > GRACE_PERIOD_MINUTES;
    const grace = GRACE_PERIOD_MINUTES * 60_000;
    let state: ShiftState;
    // A clock-out forgotten on a finished day does not mean they are still working.
    if (c && (c.clockOut || dayOver)) state = "done";
    else if (c) state = late ? "late" : "working";
    else if (to && now > to) state = "absent";
    else if (from && now.getTime() > from.getTime() + grace) state = "missing";
    else state = "later";
    const begun = c ? new Date(c.clockIn) : from;
    const done = state === "done" ? 100 : c && begun && to ? Math.min(100, Math.max(0, ((now.getTime() - begun.getTime()) / Math.max(1, to.getTime() - begun.getTime())) * 100)) : 0;
    return {
      userId, name: name(userId), crew: crewOf(positions.get(userId)), photo: (c?.photo && photos.get(c.photo)) || null,
      state, start: from?.toISOString() ?? null, end: to?.toISOString() ?? null, clockIn: c?.clockIn ?? null, clockOut: c?.clockOut ?? null, lateMinutes, done,
    };
  };

  return outlets.map((o) => {
    const ids = new Set<string>();
    for (const r of shift.values()) if (r.outletId === o.id && !(leave.has(r.userId) && !clock.has(r.userId))) ids.add(r.userId);
    for (const c of clock.values()) if (c.outletId === o.id && !shift.has(c.userId)) ids.add(c.userId);
    const here = roster.filter((r) => r.outletId === o.id && !clock.has(r.userId));
    return {
      outletId: o.id, name: o.name,
      people: [...ids].map(person).sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.start ?? "").localeCompare(b.start ?? "") || a.name.localeCompare(b.name)),
      resting: [...new Set(here.filter((r) => isRest(r) && !shift.has(r.userId) && !leave.has(r.userId)).map((r) => name(r.userId)))].sort(),
      leave: [...new Set(here.filter((r) => leave.has(r.userId)).map((r) => name(r.userId)))].sort(),
    };
  }).filter((o) => o.people.length || o.resting.length || o.leave.length);
}
