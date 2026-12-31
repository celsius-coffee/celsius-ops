// Ops checks: clock-ins, stock counts, reviews, checklists, store status, rosters.
//
// RECORD ONLY. These used to message staff and managers on WhatsApp; the owner
// removed that on 31 Dec 2026 ("remove staff reminders. no need anymore for ops").
// Nothing in this file may send a message. Each check still writes what it finds to
// the OpsAlert ledger once (the weekly ops read uses it), and the checklist
// pass still gives each overdue checklist an owner, which staff performance reads.
//
// OPS_NUDGES_MODE: off | shadow (log only, no writes) | armed (default).

import { prisma } from "@/lib/prisma";
import { findNoClockInBreaches, detectReviews, detectPosNotOpen, detectMenuSnoozed } from "@/lib/ops-pulse/detectors";
import { recordBreach } from "@/lib/ops-pulse/ledger";
import { resolveOutletSupervisors } from "@/lib/ops-pulse/router";
import type { Assignee, Breach } from "@/lib/ops-pulse/types";
import { THRESHOLDS } from "@/lib/ops-pulse/config";

export type NudgesMode = "off" | "shadow" | "armed";
// Default ARMED. Pause via OPS_NUDGES_MODE=off|shadow in Vercel.
export function nudgesMode(): NudgesMode {
  const m = (process.env.OPS_NUDGES_MODE || "armed").trim().toLowerCase();
  return m === "off" || m === "shadow" ? m : "armed";
}

// Stock counts follow the owner-set schedule (Settings → Stock Count): regular
// counts on chosen weekdays + a full count on chosen month-end dates. Stored in
// appConfig. Default mirrors the settings default (Sun/Tue/Thu + 28-31).
const STOCK_SCHEDULE_KEY = "stock_count_schedule";
const DEFAULT_STOCK_SCHEDULE = { weeklyDays: [0, 2, 4], endOfMonthDays: [28, 29, 30, 31] };

async function getStockSchedule(): Promise<{ weeklyDays: number[]; endOfMonthDays: number[] }> {
  const c = await prisma.appConfig.findUnique({ where: { key: STOCK_SCHEDULE_KEY } });
  const v = (c?.value ?? null) as { weeklyDays?: number[]; endOfMonthDays?: number[] } | null;
  return {
    weeklyDays: v?.weeklyDays ?? DEFAULT_STOCK_SCHEDULE.weeklyDays,
    endOfMonthDays: v?.endOfMonthDays ?? DEFAULT_STOCK_SCHEDULE.endOfMonthDays,
  };
}

function mytYmd(now: Date): string {
  return new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
}
function mask(p: string | null): string | null {
  if (!p) return null;
  const d = p.replace(/[^0-9]/g, "");
  return d.length <= 4 ? "****" : `••••${d.slice(-4)}`;
}

export interface NudgeRunResult {
  mode: NudgesMode;
  ranAt: string;
  items: number; // distinct breaches recorded (new, in armed) / seen (shadow)
}

// ── 1. No clock-in ──────────────────────────────────────────────────────────
export async function runClockInNudges(now = new Date()): Promise<NudgeRunResult> {
  const mode = nudgesMode();
  const ranAt = now.toISOString();
  if (mode === "off") return { mode, ranAt, items: 0 };

  const breaches = await findNoClockInBreaches(now);
  if (breaches.length === 0) return { mode, ranAt, items: 0 };

  const ids = [...new Set(breaches.map((b) => String(b.detail.userId ?? "")).filter(Boolean))];
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, fullName: true, phone: true } })
    : [];
  const byId = new Map(users.map((u) => [u.id, u]));

  let items = 0;
  for (const b of breaches) {
    const uid = String(b.detail.userId ?? "");
    const u = byId.get(uid);
    const phone = u?.phone ?? null;
    const name = u ? u.fullName || u.name : uid;
    const startTime = String(b.detail.scheduledStart ?? "").slice(0, 5) || "today";

    if (mode === "shadow") {
      console.log("[ops-nudge:clockin:shadow]", JSON.stringify({ staff: name, phone: mask(phone), outlet: b.outletName, start: startTime }));
      items += 1;
      continue;
    }

    // armed — dedupe so each no-show is recorded once per day.
    const primary: Assignee | null = u ? { userId: u.id, name, phone, role: "staff", fallback: false } : null;
    const { isNew } = await recordBreach(b, primary);
    if (!isNew) continue;
    items += 1;
  }
  return { mode, ranAt, items };
}

// ── 2. Stock count — schedule-driven ────────────────────────────────────────
// Follows the owner's Stock Count schedule (Settings → Stock Count): fires ONLY
// on a configured count day — a chosen weekday (regular count) or a month-end
// date (full count) — for outlets that haven't logged a SUBMITTED/REVIEWED count
// THAT day. Returns [] on non-count days, so it never nudges off-schedule.
export async function findScheduledStockBreaches(now: Date): Promise<Breach[]> {
  const sched = await getStockSchedule();
  const myt = new Date(now.getTime() + 8 * 3600_000);
  const weekday = myt.getUTCDay(); // 0=Sun … 6=Sat (myt instant read as UTC)
  const dom = myt.getUTCDate();
  const isWeekly = sched.weeklyDays.includes(weekday);
  const isMonthEnd = sched.endOfMonthDays.includes(dom);
  if (!isWeekly && !isMonthEnd) return []; // not a scheduled count day → nothing due
  const full = isMonthEnd; // month-end date = full count

  const ymd = mytYmd(now);
  const dayStart = new Date(`${ymd}T00:00:00+08:00`);
  const [outlets, todayCounts] = await Promise.all([
    prisma.outlet.findMany({ where: { status: "ACTIVE", type: "OUTLET" }, select: { id: true, name: true } }),
    prisma.stockCount.findMany({
      where: { status: { in: ["SUBMITTED", "REVIEWED"] }, countDate: { gte: dayStart } },
      select: { outletId: true },
    }),
  ]);
  const countedToday = new Set(todayCounts.map((r) => r.outletId));
  const label = full ? "Full stock count" : "Stock count";

  const breaches: Breach[] = [];
  for (const o of outlets) {
    if (countedToday.has(o.id)) continue;
    breaches.push({
      signal: "STOCK_COUNT",
      outletId: o.id,
      outletName: o.name,
      severity: "MED",
      routeKey: "operations",
      dedupeKey: `STOCK_NUDGE:${o.id}:${ymd}`, // one nudge per outlet per day
      summary: `${label} due today at ${o.name} — not logged yet.`,
      detail: { full, when: "today" },
    });
  }
  return breaches;
}

export async function runStockCountNudges(now = new Date()): Promise<NudgeRunResult> {
  const mode = nudgesMode();
  const ranAt = now.toISOString();
  if (mode === "off") return { mode, ranAt, items: 0 };

  const breaches = await findScheduledStockBreaches(now);
  if (breaches.length === 0) return { mode, ranAt, items: 0 };

  // Recorded against the outlet's supervisor.
  let items = 0;
  for (const b of breaches) {
    const supervisors = await resolveOutletSupervisors(b.outletId);
    const full = Boolean((b.detail as { full?: boolean }).full);

    if (mode === "shadow") {
      console.log("[ops-nudge:stock:shadow]", JSON.stringify({ outlet: b.outletName, supervisors: supervisors.map((t) => t.name), full }));
      items += 1;
      continue;
    }

    const { isNew } = await recordBreach(b, supervisors[0] ?? null);
    if (!isNew) continue;
    items += 1;
  }
  return { mode, ranAt, items };
}

// ── 3. Bad reviews ───────────────────────────────────────────────────────────
// New negative reviews (internal QR <=2*, Google <=3*), each recorded once, ever.
export async function runReviewNudges(now = new Date()): Promise<NudgeRunResult> {
  const mode = nudgesMode();
  const ranAt = now.toISOString();
  if (mode === "off") return { mode, ranAt, items: 0 };

  let items = 0;
  for (const b of await detectReviews(now)) {
    if (mode === "shadow") {
      console.log("[ops-nudge:review:shadow]", JSON.stringify({ outlet: b.outletName, summary: b.summary }));
    } else if (!(await recordBreach(b, null)).isNew) {
      continue;
    }
    items += 1;
  }
  return { mode, ranAt, items };
}

// ── 4. Checklist not done → give it a fair owner (STATION + balance) ──
// FAIR model (owner choice 2026-06-29): EVERY checklist gets exactly ONE fair owner.
// Eligibility = people whose SHIFT covers the task's slot (roster start/end + clock-
// in — not someone who clocked in and left). Station-specific SOPs → the eligible
// person in that station (station from JOB POSITION, hr_employee_profiles, since the
// roster is mostly Opening/Closing segments); "shared" (opening/closing/grease trap)
// & "cleaning" → ANY eligible crew member, picked LIGHTEST-loaded so the collective
// work rotates fairly across the crew over time. An explicit assignedToId wins if on
// shift. No eligible staff → recorded as unowned. Fairness = own-your-station + balanced
// shared load + the roster rotating who works. ROSTER=plan, CLOCK-IN=truth (never
// blame an absent person). Owner PERSISTED to assignedToId so the app shows it +
// completion attributes. Same-day, recently overdue (grace–3h); deduped per (checklist,
// person). Design: docs/design/checklist-individual-accountability.md.
const CHECKLIST_OWNER_WINDOW_MS = 3 * 3_600_000;
// House areas a SOP can belong to. FOH = front of house (bar/barista), BOH =
// back of house (kitchen), "lead" = supervisor, "shared" = anyone on shift
// (whole-outlet work: opening/closing/grease trap). A SOP carries a SET of
// these (Sop.stations) — it can be FOH+BOH.
type Station = "foh" | "boh" | "lead" | "shared";
// FALLBACK ONLY. The stations of record are Sop.stations (set per SOP in the
// backoffice). This title map is used solely when a SOP hasn't been tagged yet,
// so a fresh/untagged SOP still routes somewhere sane. Keep it in sync with the
// backfill in migration 20260706_sop_station.
const SOP_STATION: Record<string, Station> = {
  "coffee calibration": "foh",
  "fridge & storage": "boh",
  "first food out": "boh",
  "grease trap cleaning": "shared",
  "ice machine cleaning": "foh", // machine lives at the bar
  "pest control check": "boh",
  "opening checklist": "shared",
  closing: "shared",
  "door & window cleaning": "foh",
  "toilet cleaning": "shared",
};
// Stations of record = Sop.stations; fall back to the title map, then "shared".
const resolveStations = (title: string | null | undefined, stations: Station[] | null | undefined): Station[] => {
  if (stations && stations.length > 0) return stations;
  const s = SOP_STATION[(title ?? "").toLowerCase()];
  return s ? [s] : ["shared"];
};
// Job positions (hr_employee_profiles.position, lowercased) that staff each area.
const STATION_POSITIONS: Record<string, string[]> = {
  foh: ["barista", "barista lead", "cashier"],
  boh: ["kitchen crew", "kitchen lead"],
  lead: ["supervisor", "manager", "shift lead", "barista lead", "kitchen lead"],
};
// A person matches an area by their explicit HR-profile stations (if any set),
// otherwise by their job position. The stations are multi-valued so a floating
// shift lead/supervisor can be tagged FOH+BOH and be eligible for both.
const inStation = (p: { position: string; stations?: string[] | null }, station: Station): boolean =>
  p.stations && p.stations.length > 0
    ? p.stations.includes(station)
    : (STATION_POSITIONS[station]?.includes(p.position) ?? false);
// Eligibility for a SOP's set of areas: a "shared" (or unmapped) SOP is anyone
// on shift; otherwise the union of people matching any of its areas.
const matchesAnyStation = (p: { position: string; stations?: string[] | null }, sopStations: Station[]): boolean =>
  sopStations.includes("shared") || sopStations.some((s) => inStation(p, s));
// "HH:MM[:SS]" → minutes since midnight (null if unparseable).
const toMin = (t: string | null): number | null => {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};
// Is a shift on at `slotMin`? Used to scope SHARED checklists to the crew actually
// on that shift (a morning person who clocked in and left ≠ accountable for the
// 18:00 grease trap). Unknown window → don't exclude.
const shiftCovers = (startTime: string | null, endTime: string | null, slotMin: number): boolean => {
  const s = toMin(startTime);
  const e = toMin(endTime);
  if (s === null || e === null) return true;
  return e >= s ? slotMin >= s && slotMin <= e : slotMin >= s || slotMin <= e; // overnight shift
};

export async function runChecklistNudges(now = new Date()): Promise<NudgeRunResult> {
  const mode = nudgesMode();
  const ranAt = now.toISOString();
  if (mode === "off") return { mode, ranAt, items: 0 };

  const ymd = new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
  const dayStart = new Date(`${ymd}T00:00:00+08:00`);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const overdueCutoff = new Date(now.getTime() - THRESHOLDS.checklist.graceMinutes * 60_000);
  const windowStart = new Date(Math.max(dayStart.getTime(), now.getTime() - CHECKLIST_OWNER_WINDOW_MS));

  const overdue = await prisma.checklist.findMany({
    where: { status: { in: ["PENDING", "IN_PROGRESS"] }, dueAt: { gte: windowStart, lt: overdueCutoff } },
    select: {
      id: true,
      outletId: true,
      shift: true,
      timeSlot: true,
      assignedToId: true,
      outlet: { select: { name: true, status: true } },
      sop: { select: { title: true, stations: true } },
    },
    orderBy: { dueAt: "asc" },
    take: 200,
  });
  const active = overdue.filter((c) => c.outletId && c.outlet?.status === "ACTIVE");
  if (active.length === 0) return { mode, ranAt, items: 0 };

  // Today's published roster (with each person's JOB POSITION = their station) +
  // today's clock-ins, batched once. The roster gives PRESENCE; the profile gives
  // the station. De-duped to one row per present user.
  const roster = await prisma.$queryRaw<
    Array<{ outlet_id: string; position: string; stations: string[]; user_id: string; name: string; phone: string | null; start_time: string | null; end_time: string | null }>
  >`
    SELECT sch.outlet_id, lower(coalesce(p.position, '')) AS position, coalesce(p.stations, '{}') AS stations,
           u.id AS user_id, u.name, u.phone,
           s.start_time::text AS start_time, s.end_time::text AS end_time
    FROM hr_schedule_shifts s
    JOIN hr_schedules sch ON sch.id = s.schedule_id
    JOIN "User" u ON u.id = s.user_id
    LEFT JOIN hr_employee_profiles p ON p.user_id = u.id
    WHERE s.shift_date = ${ymd}::date AND sch.published_at IS NOT NULL AND u.status = 'ACTIVE'
  `;
  const clockRows = await prisma.$queryRaw<Array<{ user_id: string }>>`
    SELECT DISTINCT user_id FROM hr_attendance_logs WHERE clock_in >= ${dayStart} AND clock_in < ${dayEnd}
  `;
  const clockedIn = new Set(clockRows.map((r) => r.user_id));
  type Present = { outlet_id: string; position: string; stations: string[]; user_id: string; name: string; phone: string; start_time: string | null; end_time: string | null };
  const present = [
    ...new Map(
      roster.filter((r): r is Present => !!r.phone && clockedIn.has(r.user_id)).map((r) => [r.user_id, r]),
    ).values(),
  ];
  const presentByOutlet = new Map<string, Present[]>();
  for (const p of present) (presentByOutlet.get(p.outlet_id) ?? presentByOutlet.set(p.outlet_id, []).get(p.outlet_id)!).push(p);

  // Balance: seed each present person's load from the checklists already assigned to
  // them today, so we even out the day's total — not just this run's items.
  const loadRows = await prisma.$queryRaw<Array<{ uid: string; n: bigint }>>`
    SELECT "assignedToId" AS uid, count(*) AS n FROM "Checklist"
    WHERE "date" >= ${dayStart} AND "date" < ${dayEnd} AND "assignedToId" IS NOT NULL GROUP BY 1
  `;
  const load = new Map<string, number>(loadRows.map((r) => [r.uid, Number(r.n)]));
  const lightest = (pool: Present[]): Present | null => {
    let best: Present | null = null;
    for (const p of pool) if (!best || (load.get(p.user_id) ?? 0) < (load.get(best.user_id) ?? 0)) best = p;
    return best;
  };

  type Item = { id: string; label: string; outletId: string; outletName: string };
  const byOwner = new Map<string, { name: string; phone: string; items: Item[] }>();
  const unowned = new Map<string, { name: string; items: Item[] }>();

  for (const c of active) {
    const stations = resolveStations(c.sop?.title, c.sop?.stations);
    const item: Item = {
      id: c.id,
      label: `${c.sop?.title ?? "Checklist"} (${String(c.shift).toLowerCase()})`,
      outletId: c.outletId,
      outletName: c.outlet!.name,
    };
    const here = presentByOutlet.get(c.outletId) ?? [];
    // Eligible = people whose SHIFT covers the task's slot (not someone who clocked
    // in and left). Unknown slot → everyone present at the outlet.
    const slotMin = toMin(c.timeSlot);
    const crew = slotMin === null ? here : here.filter((p) => shiftCovers(p.start_time, p.end_time, slotMin));

    // 1. explicit assignment wins if that person is on shift.
    let owner = crew.find((p) => p.user_id === c.assignedToId) ?? null;
    if (!owner) {
      // 2. EVERY task gets ONE fair owner. Area-specific (FOH/BOH/lead) → the
      //    people matching any of the SOP's areas; "shared" → the whole on-shift
      //    crew. Either way the LIGHTEST-loaded is picked, so the shared work
      //    rotates fairly across the crew over time (= the fair/shared part).
      let pool = crew.filter((p) => matchesAnyStation(p, stations));
      if (pool.length === 0) pool = crew.filter((p) => inStation(p, "lead")); // no area person → lead
      if (pool.length === 0) pool = crew; // last resort: anyone on shift
      owner = lightest(pool);
    }
    if (owner?.phone) {
      load.set(owner.user_id, (load.get(owner.user_id) ?? 0) + 1); // keep balancing within this run
      const o = byOwner.get(owner.user_id) ?? { name: owner.name, phone: owner.phone, items: [] };
      o.items.push(item);
      byOwner.set(owner.user_id, o);
      // Persist the fair assignment (armed) so the app shows the owner + completion
      // attributes to them — assignment, not just a reminder.
      if (mode === "armed" && c.assignedToId !== owner.user_id) {
        await prisma.checklist.update({ where: { id: c.id }, data: { assignedToId: owner.user_id } }).catch(() => {});
      }
    } else {
      const u = unowned.get(c.outletId) ?? { name: c.outlet!.name, items: [] };
      u.items.push(item);
      unowned.set(c.outletId, u);
    }
  }

  // dedupeKey includes WHO, so each checklist is recorded once per owner.
  const mkBreach = (it: Item, who: string): Breach => ({
    signal: "CHECKLIST",
    outletId: it.outletId,
    outletName: it.outletName,
    severity: "MED",
    routeKey: "operations",
    dedupeKey: `CHECKLIST_NUDGE:${it.id}:${who}`,
    summary: `${it.label} overdue — ${it.outletName}`,
    detail: { checklistId: it.id },
  });

  let items = 0;

  // One record per overdue checklist, against its owner. Shadow never writes.
  for (const [userId, o] of byOwner) {
    let fresh: Item[] = o.items;
    if (mode === "armed") {
      fresh = [];
      for (const it of o.items) {
        const { isNew } = await recordBreach(mkBreach(it, userId), { userId, name: o.name, phone: o.phone, role: "staff", fallback: false });
        if (isNew) fresh.push(it);
      }
    }
    if (fresh.length === 0) continue;
    items += fresh.length;
    if (mode === "shadow") {
      console.log("[ops-nudge:checklist:shadow]", JSON.stringify({ to: o.name, items: fresh.map((f) => f.label) }));
    }
  }

  // Unowned = no one clocked in at the outlet. One record per outlet per day.
  for (const [outletId, u] of unowned) {
    const rosteredHere = new Set(roster.filter((r) => r.outlet_id === outletId).map((r) => r.user_id));
    const presentHere = [...rosteredHere].filter((id) => clockedIn.has(id)).length;
    const line = `${u.name}: ${u.items.length} overdue checklist${u.items.length === 1 ? "" : "s"} with no owner on shift — ${rosteredHere.size} rostered, ${presentHere} clocked in via the app`;
    const b: Breach = {
      signal: "CHECKLIST",
      outletId,
      outletName: u.name,
      severity: "MED",
      routeKey: "operations",
      dedupeKey: `CHECKLIST_UNOWNED:${outletId}:${ymd}`, // once per outlet-day
      summary: line,
      detail: { count: u.items.length, rostered: rosteredHere.size, clockedIn: presentHere },
    };
    if (mode === "armed") {
      const { isNew } = await recordBreach(b, null);
      if (!isNew) continue;
    }
    items += u.items.length;
    if (mode === "shadow") {
      console.log("[ops-nudge:checklist:shadow:unowned]", JSON.stringify({ outlet: u.name, items: u.items.map((f) => f.label) }));
    }
  }
  return { mode, ranAt, items };
}

// ── 4b. Shift-start fair PRE-assignment (Sprint 0, verifier-agent design) ─────
// The JIT engine above assigns owners only when a checklist is ALREADY overdue
// and only to clocked-in staff — so on low clock-in-adoption days everything
// stays ownerless, and unowned checklists complete at 0% (0/279 in the 10 days
// to 2026-07-05, vs 56% when assigned). This pass assigns every still-unowned
// checklist for TODAY a fair owner from the published ROSTER (the plan), using
// the same station + lightest-load rules, so the app shows ownership all day.
// Clock-in stays the truth at nudge time: the JIT pass re-owns to whoever is
// actually present ("explicit assignment wins IF on shift"), so a pre-assigned
// absentee is never held to a shift they didn't work.
// Design: docs/design/verifier-agent.md.
export interface AssignRunResult {
  mode: NudgesMode;
  ranAt: string;
  scanned: number; // unassigned checklists for today
  assigned: number; // owners persisted (or would-be, in shadow)
}

export async function assignTodaysChecklists(now = new Date()): Promise<AssignRunResult> {
  const mode = nudgesMode();
  const ranAt = now.toISOString();
  if (mode === "off") return { mode, ranAt, scanned: 0, assigned: 0 };

  const ymd = mytYmd(now);
  // Checklist.date is @db.Date, stored as UTC midnight of the MYT calendar day
  // (matches the staff generator and the linker).
  const dateOnly = new Date(`${ymd}T00:00:00Z`);
  const dayStart = new Date(`${ymd}T00:00:00+08:00`);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);

  const unassigned = await prisma.checklist.findMany({
    where: { date: dateOnly, assignedToId: null, status: { in: ["PENDING", "IN_PROGRESS"] } },
    select: {
      id: true,
      outletId: true,
      timeSlot: true,
      outlet: { select: { name: true, status: true } },
      sop: { select: { title: true, stations: true } },
    },
    orderBy: { dueAt: "asc" },
    take: 300,
  });
  const todo = unassigned.filter((c) => c.outletId && c.outlet?.status === "ACTIVE");
  if (todo.length === 0) return { mode, ranAt, scanned: 0, assigned: 0 };

  // Today's PUBLISHED roster with job positions — presence (clock-in) is NOT
  // required here: this is plan-ownership, and the JIT nudge pass corrects to
  // whoever actually shows up.
  const roster = await prisma.$queryRaw<
    Array<{ outlet_id: string; position: string; stations: string[]; user_id: string; start_time: string | null; end_time: string | null }>
  >`
    SELECT sch.outlet_id, lower(coalesce(p.position, '')) AS position, coalesce(p.stations, '{}') AS stations,
           u.id AS user_id, s.start_time::text AS start_time, s.end_time::text AS end_time
    FROM hr_schedule_shifts s
    JOIN hr_schedules sch ON sch.id = s.schedule_id
    JOIN "User" u ON u.id = s.user_id
    LEFT JOIN hr_employee_profiles p ON p.user_id = u.id
    WHERE s.shift_date = ${ymd}::date AND sch.published_at IS NOT NULL AND u.status = 'ACTIVE'
  `;
  type Rostered = { outlet_id: string; position: string; stations: string[]; user_id: string; start_time: string | null; end_time: string | null };
  const rosterByOutlet = new Map<string, Rostered[]>();
  for (const r of roster) (rosterByOutlet.get(r.outlet_id) ?? rosterByOutlet.set(r.outlet_id, []).get(r.outlet_id)!).push(r);

  // Same day-total load balancing as the JIT pass.
  const loadRows = await prisma.$queryRaw<Array<{ uid: string; n: bigint }>>`
    SELECT "assignedToId" AS uid, count(*) AS n FROM "Checklist"
    WHERE "date" >= ${dayStart} AND "date" < ${dayEnd} AND "assignedToId" IS NOT NULL GROUP BY 1
  `;
  const load = new Map<string, number>(loadRows.map((r) => [r.uid, Number(r.n)]));
  const lightestRostered = (pool: Rostered[]): Rostered | null => {
    let best: Rostered | null = null;
    for (const p of pool) if (!best || (load.get(p.user_id) ?? 0) < (load.get(best.user_id) ?? 0)) best = p;
    return best;
  };

  let assigned = 0;
  for (const c of todo) {
    const here = rosterByOutlet.get(c.outletId) ?? [];
    const slotMin = toMin(c.timeSlot);
    // One row per user among shifts covering the task's slot (split shifts dedupe).
    const crew = [
      ...new Map(
        (slotMin === null ? here : here.filter((p) => shiftCovers(p.start_time, p.end_time, slotMin))).map(
          (p) => [p.user_id, p],
        ),
      ).values(),
    ];
    if (crew.length === 0) continue; // no rostered shift covers it — roster gap, alert #7's turf

    const stations = resolveStations(c.sop?.title, c.sop?.stations);
    let pool = crew.filter((p) => matchesAnyStation(p, stations));
    if (pool.length === 0) pool = crew.filter((p) => inStation(p, "lead"));
    if (pool.length === 0) pool = crew;
    const owner = lightestRostered(pool);
    if (!owner) continue;

    if (mode === "shadow") {
      console.log("[ops-assign:shadow]", JSON.stringify({ checklist: c.sop?.title, outlet: c.outlet!.name, to: owner.user_id.slice(0, 8) }));
    } else {
      await prisma.checklist.update({ where: { id: c.id }, data: { assignedToId: owner.user_id } }).catch(() => {});
    }
    load.set(owner.user_id, (load.get(owner.user_id) ?? 0) + 1);
    assigned += 1;
  }
  return { mode, ranAt, scanned: todo.length, assigned };
}

// ── 5. Store status: POS not open + menu items off ───────────────────────────
//   • POS_NOT_OPEN — an active outlet past its open time with no till session.
//   • MENU_SNOOZED — items switched off the menu, during business hours only.
// Deduped by the ledger (POS per outlet/day; menu per set of items).
export async function runStoreStatusNudges(now = new Date()): Promise<NudgeRunResult> {
  const mode = nudgesMode();
  const ranAt = now.toISOString();
  if (mode === "off") return { mode, ranAt, items: 0 };

  const [posNot, menuAll] = await Promise.all([
    detectPosNotOpen(now).catch((e) => {
      console.error("[ops-nudge:store] pos-not-open detector failed:", e);
      return [] as Breach[];
    }),
    detectMenuSnoozed(now).catch((e) => {
      console.error("[ops-nudge:store] menu-snoozed detector failed:", e);
      return [] as Breach[];
    }),
  ]);

  // Menu-86 is only worth recording while the outlet is trading (someone can fix it);
  // outside business hours, hold it — the detector re-finds it next run, and the
  // set-keyed dedupe means it is still recorded exactly once. POS-not-open needs no
  // gate: the detector only fires after the outlet's own open time.
  let menu = menuAll;
  if (menuAll.length > 0) {
    const hours = await prisma.outlet.findMany({
      where: { id: { in: [...new Set(menuAll.map((b) => b.outletId))] } },
      select: { id: true, openTime: true, closeTime: true },
    });
    const hoursById = new Map(hours.map((o) => [o.id, o]));
    const myt = new Date(now.getTime() + 8 * 3_600_000);
    const nowMin = myt.getUTCHours() * 60 + myt.getUTCMinutes();
    const toMinOr = (t: string | null | undefined, fallback: number): number => {
      const [h, m] = (t ?? "").split(":").map(Number);
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : fallback;
    };
    menu = menuAll.filter((b) => {
      const o = hoursById.get(b.outletId);
      const open = toMinOr(o?.openTime, 8 * 60);
      const close = toMinOr(o?.closeTime, 22 * 60);
      return nowMin >= open && nowMin <= close;
    });
  }

  const breaches = [...posNot, ...menu];
  if (breaches.length === 0) return { mode, ranAt, items: 0 };

  let items = 0;
  for (const b of breaches) {
    if (mode === "shadow") {
      console.log("[ops-nudge:store:shadow]", JSON.stringify({ outlet: b.outletName, summary: b.summary }));
    } else if (!(await recordBreach(b, null)).isNew) {
      continue;
    }
    items += 1;
  }
  return { mode, ranAt, items };
}

// ── 6. Roster not published ────────────────────────────────────────
// The guardrail for the silent roster gap (Shah Alam, week of 2026-06-29: the
// roster was BUILT at 00:26 but the publish never landed; the ops loops treated
// the whole outlet as unrostered for 5 days and nobody was told). Every active
// outlet must have a PUBLISHED schedule covering the current week: without one,
// staff can't be assigned checklists, the lateness nudge has nothing to measure
// against, and the on-shift team resolves empty. Distinguishes "built but not
// published" (one click) from "no roster created" (real work).
// Deduped per (outlet, week, day).
export async function runRosterPublishNudges(now = new Date()): Promise<NudgeRunResult> {
  const mode = nudgesMode();
  const ranAt = now.toISOString();
  if (mode === "off") return { mode, ranAt, items: 0 };

  const ymd = mytYmd(now);
  // Monday of the current MYT week — the dedupe anchor for outlets with no
  // schedule row at all (rows with a draft dedupe on the draft's own week_start).
  const myt = new Date(now.getTime() + 8 * 3_600_000);
  const monday = new Date(
    Date.UTC(myt.getUTCFullYear(), myt.getUTCMonth(), myt.getUTCDate() - ((myt.getUTCDay() + 6) % 7)),
  )
    .toISOString()
    .slice(0, 10);
  const outlets = await prisma.outlet.findMany({
    where: { status: "ACTIVE", type: "OUTLET" },
    select: { id: true, name: true },
  });
  if (outlets.length === 0) return { mode, ranAt, items: 0 };

  // Schedules covering today, any status. status juggling ends at the trigger
  // (migration 068): status='published' <=> published_at set, so gate on status.
  const rows = await prisma.$queryRaw<
    Array<{ outlet_id: string; status: string; week_start: string; shifts: bigint }>
  >`
    SELECT sc.outlet_id, sc.status, sc.week_start::text AS week_start,
           (SELECT count(*) FROM hr_schedule_shifts s WHERE s.schedule_id = sc.id) AS shifts
    FROM hr_schedules sc
    WHERE sc.week_start <= ${ymd}::date AND sc.week_end >= ${ymd}::date
  `;
  const byOutlet = new Map<string, { status: string; week_start: string; shifts: number }[]>();
  for (const r of rows) {
    (byOutlet.get(r.outlet_id) ?? byOutlet.set(r.outlet_id, []).get(r.outlet_id)!).push({
      status: r.status,
      week_start: r.week_start,
      shifts: Number(r.shifts),
    });
  }

  let items = 0;
  for (const o of outlets) {
    const scheds = byOutlet.get(o.id) ?? [];
    if (scheds.some((s) => s.status === "published")) continue; // covered
    const draft = scheds.find((s) => s.status !== "published");
    // A built-but-unpublished roster mid-week is the worse case and reads
    // differently: those staff are working TODAY to a roster their app shows
    // as "Rest day", and weekly PT pay skips unpublished rosters entirely.
    const started = !!draft && draft.week_start <= ymd;
    const line = draft
      ? started
        ? `${o.name}: this week's roster (${draft.shifts} shifts) is UNPUBLISHED and the week has already started — staff on shift today see "Rest day" and their hours are not being priced. Publish it in HR, Schedules.`
        : `${o.name}: this week's roster is built (${draft.shifts} shifts) but NOT published. One click in HR, Schedules.`
      : `${o.name}: no roster created for this week. Staff get no checklists or lateness tracking until one is published.`;
    const b: Breach = {
      signal: "ROSTER_MISSING",
      outletId: o.id,
      outletName: o.name,
      severity: "HIGH",
      routeKey: "operations",
      // Key on the outlet + the week + the DAY. Keyed on the week alone, a
      // roster unpublished part-way through a week that had already pinged
      // stayed silent — and this check now runs hourly, so the day is what
      // keeps it to one ping per outlet per day while still catching a gap
      // that opens later in the same week.
      dedupeKey: `ROSTER_MISSING:${o.id}:${draft?.week_start ?? monday}:${ymd}`,
      summary: line,
      detail: { weekOf: ymd, built: !!draft, shifts: draft?.shifts ?? 0 },
    };
    if (mode === "armed") {
      const { isNew } = await recordBreach(b, null);
      if (!isNew) continue;
    }
    items += 1;
  }
  return { mode, ranAt, items };
}
