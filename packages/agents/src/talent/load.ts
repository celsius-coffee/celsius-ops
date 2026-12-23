// The Talent agent's reads (docs/agents/talent/birth-kit.md § 4). The hr_*
// tables are SQL-managed, read with plain SELECTs. Read only.
import type { PrismaClient } from "@prisma/client";
import { mytDay } from "../core/time";
import type { Cert, Joiner, Leaver, OnProbation } from "./checks";

type Db = Pick<PrismaClient, "$queryRawUnsafe" | "user">;

async function people(db: Db, ids: string[], status?: "ACTIVE" | "DEACTIVATED") {
  if (!ids.length) return new Map<string, { name: string; updatedAt: Date }>();
  const rows = await db.user.findMany({ where: { id: { in: ids }, ...(status ? { status } : {}) }, select: { id: true, name: true, fullName: true, updatedAt: true } });
  return new Map(rows.map((u) => [u.id, { name: u.fullName || u.name, updatedAt: u.updatedAt }]));
}

/** Active staff who joined in the last `days`, with their onboarding steps (templates that apply to their employment type) and how many are done. */
export async function loadJoiners(db: Db, days: number): Promise<Joiner[]> {
  const rows = await db.$queryRawUnsafe<{ user_id: string; joined: string; steps: number; done: number }[]>(
    `select p.user_id::text as user_id, to_char(p.join_date, 'YYYY-MM-DD') as joined,
            (select count(*) from hr_onboarding_templates t where t.is_active
               and (t.applies_to_employment_types is null or cardinality(t.applies_to_employment_types) = 0 or p.employment_type = any(t.applies_to_employment_types)))::int as steps,
            (select count(distinct g.template_id) from hr_onboarding_progress g where g.user_id = p.user_id and g.completed_at is not null)::int as done
       from hr_employee_profiles p
      where p.join_date >= (now() at time zone 'Asia/Kuala_Lumpur')::date - $1::int`, days);
  const u = await people(db, rows.map((r) => r.user_id), "ACTIVE");
  return rows.filter((r) => u.has(r.user_id)).map((r) => ({ userId: r.user_id, name: u.get(r.user_id)!.name, joined: r.joined, steps: r.steps, done: Math.min(r.done, r.steps) }));
}

/** Active full-timers with their probation end date and whether a review was submitted. */
export async function loadProbation(db: Db): Promise<OnProbation[]> {
  const rows = await db.$queryRawUnsafe<{ user_id: string; joined: string; ends: string | null; reviewed: boolean }[]>(
    `select p.user_id::text as user_id, to_char(p.join_date, 'YYYY-MM-DD') as joined, to_char(p.probation_end_date, 'YYYY-MM-DD') as ends,
            exists (select 1 from hr_probation_reviews r where r.user_id = p.user_id and coalesce(to_jsonb(r)->>'status', 'submitted') <> 'draft') as reviewed
       from hr_employee_profiles p
      where p.employment_type = 'full_time' and p.end_date is null`);
  const u = await people(db, rows.map((r) => r.user_id), "ACTIVE");
  return rows.filter((r) => u.has(r.user_id)).map((r) => ({ userId: r.user_id, name: u.get(r.user_id)!.name, joined: r.joined, ends: r.ends, reviewed: r.reviewed }));
}

/** People switched off in the last 180 days whose profile has no last day. */
export async function loadLeaversWithoutEnd(db: Db, now: Date): Promise<Leaver[]> {
  const rows = await db.$queryRawUnsafe<{ user_id: string }[]>(`select user_id::text as user_id from hr_employee_profiles where end_date is null`);
  const u = await people(db, rows.map((r) => r.user_id), "DEACTIVATED");
  return [...u.entries()].filter(([, v]) => now.getTime() - v.updatedAt.getTime() <= 180 * 86_400_000)
    .map(([id, v]) => ({ userId: id, name: v.name, deactivatedOn: mytDay(v.updatedAt) }));
}

/** Active staff's certificates expired in the last 90 days or expiring in the next `ahead` days. */
export async function loadCerts(db: Db, ahead: number): Promise<Cert[]> {
  const rows = await db.$queryRawUnsafe<{ id: string; user_id: string; name: string; expires: string }[]>(
    `select id::text as id, user_id::text as user_id, coalesce(name, cert_type::text) as name, to_char(expires_at, 'YYYY-MM-DD') as expires
       from hr_certifications
      where expires_at is not null
        and expires_at between (now() at time zone 'Asia/Kuala_Lumpur')::date - 90 and (now() at time zone 'Asia/Kuala_Lumpur')::date + $1::int`, ahead);
  const u = await people(db, [...new Set(rows.map((r) => r.user_id))], "ACTIVE");
  return rows.filter((r) => u.has(r.user_id)).map((r) => ({ id: r.id, name: r.name, person: u.get(r.user_id)!.name, expires: r.expires }));
}
