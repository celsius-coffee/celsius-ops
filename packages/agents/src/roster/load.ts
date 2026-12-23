// The Roster agent's reads (docs/agents/roster/birth-kit.md § 4). The hr_*
// tables are SQL-managed (not in the Prisma schema), so they are read with
// plain SELECTs; optional columns go through to_jsonb so a renamed column
// reads as empty instead of failing the run. Read only.
import type { PrismaClient } from "@prisma/client";
import type { ForecastSales } from "../forecaster/load";
import type { ClockIn, PendingOt, Shift, Undecided, WeekRoster } from "./checks";

type Db = Pick<PrismaClient, "$queryRawUnsafe" | "user" | "outlet">;

async function names(db: Db, userIds: string[], outletIds: string[]) {
  const [users, outlets] = await Promise.all([
    userIds.length ? db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } }) : [],
    outletIds.length ? db.outlet.findMany({ where: { id: { in: outletIds } }, select: { id: true, name: true } }) : [],
  ]);
  return { user: new Map(users.map((u) => [u.id, u.name])), outlet: new Map(outlets.map((o) => [o.id, o.name])) };
}

/** Outlets with clock-ins in the last 28 days: the ones that need a roster. */
export async function loadRosterOutlets(db: Db): Promise<{ id: string; name: string }[]> {
  const rows = await db.$queryRawUnsafe<{ outlet_id: string }[]>(
    `select distinct outlet_id::text as outlet_id from hr_attendance_logs where clock_in > now() - interval '28 days' and outlet_id is not null`);
  const n = await names(db, [], rows.map((r) => r.outlet_id));
  return rows.map((r) => ({ id: r.outlet_id, name: n.outlet.get(r.outlet_id) ?? r.outlet_id })).filter((o) => n.outlet.has(o.id));
}

/** Each trading outlet's roster for the week starting `weekStart` (YYYY-MM-DD, a Monday). */
export async function loadWeekRosters(db: Db, weekStart: string): Promise<WeekRoster[]> {
  const outlets = await loadRosterOutlets(db);
  const rows = await db.$queryRawUnsafe<{ outlet_id: string; status: string; shifts: number }[]>(
    `select sc.outlet_id::text as outlet_id, sc.status, count(s.id)::int as shifts
       from hr_schedules sc left join hr_schedule_shifts s on s.schedule_id = sc.id
      where sc.week_start = $1::date group by 1, 2`, weekStart);
  const rank = (s: string) => ["missing", "archived", "draft", "ai_generated", "published"].indexOf(s);
  return outlets.map((o) => {
    const mine = rows.filter((r) => r.outlet_id === o.id).sort((a, b) => rank(b.status) - rank(a.status));
    const best = mine[0];
    return { outletId: o.id, outlet: o.name, status: (best?.status ?? "missing") as WeekRoster["status"], shifts: best?.shifts ?? 0 };
  });
}

/** Published shifts, clock-ins and approved leave for one day (YYYY-MM-DD, MYT). */
export async function loadAttendanceDay(db: Db, day: string): Promise<{ shifts: Shift[]; logs: ClockIn[]; onLeave: Set<string> }> {
  const [shifts, logs, leave] = await Promise.all([
    db.$queryRawUnsafe<{ user_id: string; outlet_id: string; start: string }[]>(
      `select s.user_id::text as user_id, sc.outlet_id::text as outlet_id,
              to_char(((s.shift_date + s.start_time::time) at time zone 'Asia/Kuala_Lumpur') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as start
         from hr_schedule_shifts s join hr_schedules sc on sc.id = s.schedule_id
        where s.shift_date = $1::date and sc.status = 'published'`, day),
    db.$queryRawUnsafe<{ user_id: string; outlet_id: string; clock_in: string; system_closed: boolean }[]>(
      `select user_id::text as user_id, outlet_id::text as outlet_id,
              to_char(clock_in at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as clock_in,
              coalesce(clock_out_method = 'system', false) as system_closed
         from hr_attendance_logs
        where (clock_in at time zone 'Asia/Kuala_Lumpur')::date = $1::date and coalesce(final_status, '') <> 'rejected'`, day),
    db.$queryRawUnsafe<{ user_id: string }[]>(
      `select user_id::text as user_id from hr_leave_requests
        where status in ('approved', 'ai_approved') and $1::date between start_date and end_date`, day),
  ]);
  const n = await names(db, [...new Set([...shifts, ...logs].map((r) => r.user_id))], [...new Set([...shifts, ...logs].map((r) => r.outlet_id))]);
  const nm = (id: string) => n.user.get(id) ?? "Someone";
  const on = (id: string) => n.outlet.get(id) ?? "Outlet";
  return {
    shifts: shifts.map((s) => ({ userId: s.user_id, name: nm(s.user_id), outletId: s.outlet_id, outlet: on(s.outlet_id), start: s.start })),
    logs: logs.map((l) => ({ userId: l.user_id, name: nm(l.user_id), outletId: l.outlet_id, outlet: on(l.outlet_id), clockIn: l.clock_in, systemClosed: l.system_closed })),
    onLeave: new Set(leave.map((l) => l.user_id)),
  };
}

/** Clock-ins 2 to 45 days old with no final decision, by outlet; overtime requests still pending, by person. */
export async function loadUndecided(db: Db): Promise<{ logs: Undecided[]; ot: PendingOt[] }> {
  const [logs, ot] = await Promise.all([
    db.$queryRawUnsafe<{ outlet_id: string; n: number; oldest: string }[]>(
      `select outlet_id::text as outlet_id, count(*)::int as n, to_char(min(clock_in at time zone 'Asia/Kuala_Lumpur'), 'YYYY-MM-DD') as oldest
         from hr_attendance_logs
        where final_status is null and clock_in < now() - interval '2 days' and clock_in > now() - interval '45 days'
        group by 1`),
    db.$queryRawUnsafe<{ user_id: string; hours: number; days: number }[]>(
      `select o.user_id::text as user_id, coalesce(sum((to_jsonb(o)->>'hours')::numeric), 0)::float as hours, count(*)::int as days
         from hr_overtime_requests o where o.status = 'pending' group by 1`),
  ]);
  const n = await names(db, ot.map((o) => o.user_id), logs.map((l) => l.outlet_id));
  return {
    logs: logs.map((l) => ({ outlet: n.outlet.get(l.outlet_id) ?? "Outlet", logs: l.n, oldest: l.oldest })),
    ot: ot.map((o) => ({ name: n.user.get(o.user_id) ?? "Someone", hours: Number(o.hours), days: o.days })),
  };
}

/** Hours worked at each outlet in [from, to) (clock-in to clock-out, rejected logs out). */
export async function loadHours(db: Db, from: Date, to: Date): Promise<Map<string, number>> {
  const rows = await db.$queryRawUnsafe<{ outlet_id: string; hours: number }[]>(
    `select outlet_id::text as outlet_id,
            coalesce(sum(coalesce(total_hours, extract(epoch from (clock_out - clock_in)) / 3600)), 0)::float as hours
       from hr_attendance_logs
      where clock_in >= $1 and clock_in < $2 and clock_out is not null and coalesce(final_status, '') <> 'rejected'
      group by 1`, from, to);
  return new Map(rows.map((r) => [r.outlet_id, Number(r.hours)]));
}

/** Net sales of one outlet in [from, to), from Office's unified sales. */
export async function salesBetween(sales: ForecastSales, outletId: string, from: Date, to: Date): Promise<number> {
  const rows = await sales.sales(outletId, from, new Date(to.getTime() - 1));
  return rows.reduce((a, r) => a + r.total, 0);
}
