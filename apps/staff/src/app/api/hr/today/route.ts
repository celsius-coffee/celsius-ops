import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
// Service-role client: hr_* tables are RLS-enabled with no policies. Access is
// scoped by the session gate and the per-user filters below.
import { supabaseAdmin as supabase } from "@/lib/supabase";
import { prisma } from "@/lib/prisma";
import { computeLateMinutes } from "@/lib/hr/hours";
import { serviceDay, type MomentShift } from "@/lib/today-moment";

export const dynamic = "force-dynamic";

// GET /api/hr/today: what Today needs to know the moment (lib/today-moment.ts)
// and what the Shift done screen shows. One call, own rows only.
//
//   clockedInAt   the open clock-in, if any
//   lastOut       the last clock-out
//   shifts        published work shifts from yesterday on (rest days left out, as REST_DAY_ROLE_PATTERN "rest%" does)
//   done          the last finished shift in today's service day: when they came
//                 in and left, minutes late against the roster, checklist ticks
//
// No hours or ringgit here: pay lives behind the private unlock.

const DAY = 86_400_000;

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const now = new Date();
  const today = serviceDay(now);
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - DAY).toISOString().slice(0, 10);

  const [openRes, lastRes, shiftRes] = await Promise.all([
    supabase
      .from("hr_attendance_logs")
      .select("clock_in")
      .eq("user_id", session.id)
      .is("clock_out", null)
      .order("clock_in", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("hr_attendance_logs")
      .select("clock_in, clock_out, scheduled_start, scheduled_date, outlet_id")
      .eq("user_id", session.id)
      .not("clock_out", "is", null)
      .order("clock_out", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("hr_schedule_shifts")
      .select("shift_date, start_time, end_time, role_type, notes, hr_schedules!inner(status, outlet_id)")
      .eq("user_id", session.id)
      .eq("hr_schedules.status", "published")
      .gte("shift_date", yesterday)
      .or("notes.is.null,notes.neq.pt_suggestion")
      .order("shift_date", { ascending: true })
      .limit(21),
  ]);

  if (shiftRes.error) return NextResponse.json({ error: shiftRes.error.message }, { status: 500 });

  type Row = { shift_date: string; start_time: string | null; end_time: string | null; role_type: string | null; hr_schedules: { outlet_id?: string } | null };
  const rows = ((shiftRes.data ?? []) as unknown as Row[]).filter(
    (r) => r.start_time && !(r.role_type ?? "").toLowerCase().startsWith("rest"),
  );

  const last = lastRes.data as { clock_in: string; clock_out: string; scheduled_start: string | null; scheduled_date: string | null; outlet_id: string | null } | null;

  const outletIds = [...new Set([...rows.map((r) => r.hr_schedules?.outlet_id), last?.outlet_id].filter((x): x is string => !!x))];
  const { data: outlets } = outletIds.length
    ? await supabase.from("Outlet").select("id, name").in("id", outletIds)
    : { data: [] as Array<{ id: string; name: string }> };
  const outletName = new Map((outlets ?? []).map((o) => [o.id as string, o.name as string]));

  const shifts: MomentShift[] = rows.map((r) => ({
    date: r.shift_date,
    start: r.start_time as string,
    end: r.end_time,
    outletName: r.hr_schedules?.outlet_id ? outletName.get(r.hr_schedules.outlet_id) ?? null : null,
  }));

  // The shift just finished, when it ended in today's service day.
  let done: null | {
    clockIn: string;
    clockOut: string;
    outletName: string | null;
    lateMinutes: number | null;
    ticks: number;
  } = null;
  if (last && serviceDay(new Date(last.clock_out)) === today) {
    const late = last.scheduled_start ? computeLateMinutes(last.clock_in, last.scheduled_start, last.scheduled_date) : null;
    const ticks = await prisma.checklistItem.count({
      where: {
        completedById: session.id,
        completedAt: { gte: new Date(last.clock_in), lte: new Date(last.clock_out) },
      },
    });
    done = {
      clockIn: last.clock_in,
      clockOut: last.clock_out,
      outletName: last.outlet_id ? outletName.get(last.outlet_id) ?? null : null,
      lateMinutes: late,
      ticks,
    };
  }

  return NextResponse.json({
    now: now.toISOString(),
    name: session.name ?? null,
    clockedInAt: (openRes.data as { clock_in: string } | null)?.clock_in ?? null,
    lastOut: last?.clock_out ?? null,
    shifts,
    done,
  });
}
