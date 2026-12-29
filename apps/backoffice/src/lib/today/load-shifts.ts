import { prisma } from "@/lib/prisma";
import { hrSupabaseAdmin } from "@/lib/hr/supabase";
import { signAttendancePhotos } from "@/lib/hr/photos";
import { shiftsToday, type ClockRow, type RosterRow, type ShiftOutlet } from "@/lib/today/shifts";

type ShiftRow = { user_id: string; start_time: string; end_time: string | null; role_type: string | null; hr_schedules: { outlet_id: string } | { outlet_id: string }[] | null };
type LogRow = { user_id: string; outlet_id: string; clock_in: string; clock_out: string | null; clock_in_photo_url: string | null };

/** Today's roster and clock-ins for these outlets (about 30 rows in all). */
export async function loadShifts(outlets: { id: string; name: string }[], day: string, now: Date): Promise<ShiftOutlet[]> {
  const ids = outlets.map((o) => o.id);
  const from = `${day}T00:00:00+08:00`, to = `${day}T23:59:59.999+08:00`;
  const [shifts, logs, leaves] = await Promise.all([
    hrSupabaseAdmin.from("hr_schedule_shifts").select("user_id, start_time, end_time, role_type, hr_schedules!inner(outlet_id)").eq("shift_date", day).in("hr_schedules.outlet_id", ids),
    hrSupabaseAdmin.from("hr_attendance_logs").select("user_id, outlet_id, clock_in, clock_out, clock_in_photo_url").in("outlet_id", ids).gte("clock_in", from).lte("clock_in", to),
    hrSupabaseAdmin.from("hr_leave_requests").select("user_id").eq("status", "approved").lte("start_date", day).gte("end_date", day),
  ]);
  const failed = shifts.error ?? logs.error ?? leaves.error;
  if (failed) throw new Error(failed.message);
  const roster: RosterRow[] = ((shifts.data ?? []) as ShiftRow[]).flatMap((s) => {
    const h = Array.isArray(s.hr_schedules) ? s.hr_schedules[0] : s.hr_schedules;
    return h ? [{ userId: s.user_id, outletId: h.outlet_id, start: s.start_time, end: s.end_time, role: s.role_type }] : [];
  });
  const clocks: ClockRow[] = ((logs.data ?? []) as LogRow[]).map((l) => ({ userId: l.user_id, outletId: l.outlet_id, clockIn: l.clock_in, clockOut: l.clock_out, photo: l.clock_in_photo_url }));
  const people = [...new Set([...roster, ...clocks].map((x) => x.userId))];
  const [users, profiles, photos] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: people } }, select: { id: true, name: true } }),
    hrSupabaseAdmin.from("hr_employee_profiles").select("user_id, position").in("user_id", people),
    signAttendancePhotos(clocks.map((c) => c.photo)),
  ]);
  return shiftsToday({
    day, now, outlets, roster, clocks,
    leave: new Set(((leaves.data ?? []) as { user_id: string }[]).map((l) => l.user_id)),
    names: new Map(users.map((u) => [u.id, u.name])),
    positions: new Map(((profiles.data ?? []) as { user_id: string; position: string | null }[]).map((p) => [p.user_id, p.position])),
    photos,
  });
}
