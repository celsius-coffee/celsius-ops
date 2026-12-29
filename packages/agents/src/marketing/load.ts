// The Marketing agent's reads (docs/agents/marketing/birth-kit.md § 3). Read only.
// The loop and settings tables are SQL-managed (not in Prisma), so they are
// read raw; optional columns go through to_jsonb(row).
import type { PrismaClient } from "@prisma/client";
import type { AdsMonthBill, BudgetChange, CampaignDay, CampaignWeek, LoopDay, LoopResult, RankScan } from "./checks";
import { median } from "./checks";

type Db = Pick<PrismaClient, "$queryRaw" | "geoGridScan">;
const n = (v: unknown) => Number(v ?? 0);

/** The SMS provider and the paused loops (app_settings). */
export async function loadSmsSettings(db: Db): Promise<{ provider: string | null; paused: string[] }> {
  const rows = await db.$queryRaw<{ key: string; value: unknown }[]>`
    select key, value from app_settings where key in ('sms_provider', 'loops_paused')`;
  const get = (k: string) => rows.find((r) => r.key === k)?.value;
  const p = get("sms_provider");
  const paused = get("loops_paused");
  return {
    provider: typeof p === "string" ? p : p == null ? null : String(p),
    paused: paused && typeof paused === "object" && !Array.isArray(paused) ? Object.keys(paused) : [],
  };
}

/** Texts from the rounds prepared in [from, to), by loop; rounds scheduled for later are left out. */
export async function loadLoopDay(db: Db, from: Date, to: Date, now: Date): Promise<LoopDay[]> {
  const rows = await db.$queryRaw<{ loop: string; sent: number; failed: number; waiting: number; capped: number; first_error: string | null }[]>`
    select r.loop_key as loop,
           count(*) filter (where a.sms_status = 'sent')::int as sent,
           count(*) filter (where a.sms_status = 'failed')::int as failed,
           count(*) filter (where a.arm <> 'holdout' and a.sms_status is null)::int as waiting,
           count(*) filter (where a.sms_status = 'capped')::int as capped,
           min(a.sms_message_id) filter (where a.sms_status = 'failed') as first_error
    from loop_rounds r join loop_assignments a on a.round_id = r.id
    where r.prepared_at >= ${from} and r.prepared_at < ${to} and r.status <> 'cancelled'
      and coalesce((to_jsonb(r)->>'scheduled_send_at')::timestamptz, r.prepared_at) <= ${now}
    group by r.loop_key order by r.loop_key`;
  return rows.map((r) => ({ loop: r.loop, sent: n(r.sent), failed: n(r.failed), waiting: n(r.waiting), capped: n(r.capped), firstError: r.first_error }));
}

/** Rounds measured since `since`, by loop: texted (accepted) and holdout, and who of each came back. */
export async function loadLoopResults(db: Db, since: Date): Promise<LoopResult[]> {
  const rows = await db.$queryRaw<{ loop: string; rounds: number; texted: number; texted_back: number; holdout: number; holdout_back: number; revenue: number }[]>`
    select r.loop_key as loop, count(distinct r.id)::int as rounds,
           count(*) filter (where a.arm <> 'holdout' and a.sms_status = 'sent')::int as texted,
           count(*) filter (where a.arm <> 'holdout' and a.sms_status = 'sent' and a.converted)::int as texted_back,
           count(*) filter (where a.arm = 'holdout')::int as holdout,
           count(*) filter (where a.arm = 'holdout' and a.converted)::int as holdout_back,
           coalesce(sum(a.order_revenue) filter (where a.arm <> 'holdout' and a.sms_status = 'sent'), 0)::float as revenue
    from loop_rounds r join loop_assignments a on a.round_id = r.id
    where r.status = 'measured' and r.measured_at >= ${since}
    group by r.loop_key`;
  return rows.map((r) => ({ loop: r.loop, rounds: n(r.rounds), texted: n(r.texted), textedBack: n(r.texted_back), holdout: n(r.holdout), holdoutBack: n(r.holdout_back), revenue: n(r.revenue) }));
}

/** The latest complete scan per outlet and keyword made in [from, to). */
export async function loadRankScans(db: Db, from: Date, to: Date): Promise<RankScan[]> {
  const rows = await db.geoGridScan.findMany({
    where: { createdAt: { gte: from, lt: to }, status: { not: "failed" } },
    select: { keyword: true, avgRank: true, foundPoints: true, totalPoints: true, createdAt: true, outlet: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });
  const seen = new Set<string>();
  const out: RankScan[] = [];
  for (const r of rows) {
    const k = `${r.outlet.name}|${r.keyword}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ outlet: r.outlet.name, keyword: r.keyword, avgRank: r.avgRank, found: r.foundPoints, total: r.totalPoints });
  }
  return out;
}

/** Each campaign's spend and impressions on `day` (YYYY-MM-DD), and its usual: the median of the 28 days before (days it spent). */
export async function loadAdsDay(db: Db, day: string): Promise<CampaignDay[]> {
  const rows = await db.$queryRaw<{ id: string; name: string; status: string; date: Date; cost: number; impressions: number }[]>`
    select c.id, c.name, c.status, m.date, (m.cost_micros / 1000000.0)::float as cost, m.impressions::int as impressions
    from ads_campaign c join ads_metric_daily m on m.campaign_id = c.id
    where m.date between (${day}::date - 28) and ${day}::date`;
  const by = new Map<string, { name: string; enabled: boolean; today: { cost: number; imp: number } | null; before: number[] }>();
  for (const r of rows) {
    const c = by.get(r.id) ?? by.set(r.id, { name: r.name, enabled: r.status === "ENABLED", today: null, before: [] }).get(r.id)!;
    if (r.date.toISOString().slice(0, 10) === day) c.today = { cost: n(r.cost), imp: n(r.impressions) };
    else if (n(r.cost) > 0) c.before.push(n(r.cost));
  }
  return [...by.values()].map((c) => ({
    campaign: c.name, enabled: c.enabled, costRm: c.today?.cost ?? 0, impressions: c.today?.imp ?? 0,
    usualRm: c.before.length >= 7 ? Math.round(median(c.before) * 100) / 100 : 0,
  }));
}

/** Budget changes decided in [from, to), applied or not. */
export async function loadBudgetChanges(db: Db, from: Date, to: Date): Promise<BudgetChange[]> {
  const rows = await db.$queryRaw<{ name: string; prev: number | null; next: number; by: string | null; status: string }[]>`
    select c.name, (b.prev_daily_micros / 1000000.0)::float as prev, (b.new_daily_micros / 1000000.0)::float as next, b.decided_by as by, b.status
    from ads_budget_change b join ads_campaign c on c.id = b.campaign_id
    where b.decided_at >= ${from} and b.decided_at < ${to} order by b.decided_at`;
  return rows.map((r) => ({ campaign: r.name, fromRm: r.prev == null ? null : n(r.prev), toRm: n(r.next), by: r.by, status: r.status }));
}

/** Hours since the ads metrics last synced successfully, or null when never. */
export async function loadSyncAge(db: Db, now: Date): Promise<number | null> {
  const [r] = await db.$queryRaw<{ at: Date | null }[]>`
    select max(coalesce(finished_at, started_at)) as at from ads_sync_log where status = 'OK' and kind like 'metrics%'`;
  return r?.at ? (now.getTime() - r.at.getTime()) / 3_600_000 : null;
}

/** Each campaign's week from `start` (YYYY-MM-DD, 7 days) against the 7 days before. */
export async function loadAdsWeek(db: Db, start: string): Promise<CampaignWeek[]> {
  const rows = await db.$queryRaw<{ name: string; this_week: boolean; cost: number; clicks: number; conv: number }[]>`
    with w as (select ${start}::date as d)
    select c.name, (m.date >= w.d) as this_week,
           sum(m.cost_micros / 1000000.0)::float as cost, sum(m.clicks)::int as clicks, sum(m.conversions)::float as conv
    from w, ads_campaign c join ads_metric_daily m on m.campaign_id = c.id
    where m.date >= w.d - 7 and m.date < w.d + 7
    group by c.name, (m.date >= w.d)`;
  const by = new Map<string, CampaignWeek>();
  for (const r of rows) {
    const c = by.get(r.name) ?? by.set(r.name, { campaign: r.name, costRm: 0, clicks: 0, conversions: 0, prevCostRm: 0, prevConversions: 0 }).get(r.name)!;
    if (r.this_week) { c.costRm = n(r.cost); c.clicks = n(r.clicks); c.conversions = n(r.conv); }
    else { c.prevCostRm = n(r.cost); c.prevConversions = n(r.conv); }
  }
  return [...by.values()];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Google's bills for the 4 months before `month` (YYYY-MM) against payments marked paid in Office. */
export async function loadAdsBills(db: Db, month: string): Promise<AdsMonthBill[]> {
  const rows = await db.$queryRaw<{ ym: string; billed: number; paid: number }[]>`
    with b as (
      select to_char(billing_period_start, 'YYYY-MM') as ym, sum(total_micros / 1000000.0) as billed
      from ads_invoice
      where billing_period_start >= (to_date(${month}, 'YYYY-MM') - interval '4 months') and billing_period_start < to_date(${month}, 'YYYY-MM')
      group by 1
    ), p as (
      select year_month as ym, sum(total_micros / 1000000.0) as paid from ads_payment where status in ('PAID', 'VERIFIED') group by 1
    )
    select b.ym, b.billed::float as billed, coalesce(p.paid, 0)::float as paid from b left join p on p.ym = b.ym order by b.ym`;
  return rows.map((r) => ({ month: `${MONTHS[Number(r.ym.slice(5, 7)) - 1]} ${r.ym.slice(0, 4)}`, totalRm: Math.round(n(r.billed)), paid: n(r.paid) >= n(r.billed) * 0.99 }));
}
