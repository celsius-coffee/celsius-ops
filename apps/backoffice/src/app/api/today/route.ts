import { NextRequest, NextResponse } from "next/server";
import { addDaysMYT } from "@celsius/shared";
import { getSession } from "@/lib/auth";
import { hasModuleAccess } from "@/lib/hr/scope";
import { prisma } from "@/lib/prisma";
import { salesCells } from "@/lib/sales/cells";
import { CHANNELS, dayLine, heading, pickDay, shortOutlet, sum, todayRef, type SalesCell, type Sum, type TodayCompare, type TodayDay } from "@/lib/sales/math";
import { clockNow, outletScope } from "@/lib/sales/scope";
import { loadShifts } from "@/lib/today/load-shifts";
import type { ShiftOutlet } from "@/lib/today/shifts";

export const dynamic = "force-dynamic";

// GET /api/today?outletId=&day=today|yesterday&compare=week|yesterday|average
// Today is read against the same time of day; yesterday, whole day against whole day.
// Everything on Today in one read. The page asks every two minutes; the sales
// come added up by the database (about 150 rows a day compared), so a visit
// never downloads the orders themselves.

export type TodayData = {
  at: string;
  /** which day is shown, and its date */
  day: TodayDay; date: string;
  scope: { all: boolean; outletId: string | null; outlets: { id: string; name: string }[] };
  ref: { label: string; short: string };
  now: Sum; before: Sum;
  line: { from: number; now: number[]; before: number[] };
  heading: number | null;
  channels: { key: string; label: string; now: Sum; before: Sum; byOutlet: number[] }[];
  outlets: { id: string; name: string; now: Sum; before: Sum }[];
  /** null when it could not be read; the page says so instead of showing 0 */
  reviews: { rating: number | null; count: number; drafts: number } | null;
  joined: { now: number; before: number } | null;
  shifts: ShiftOutlet[] | null;
};

export async function GET(request: NextRequest) {
  const user = await getSession();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = request.nextUrl.searchParams;
  const asked = q.get("compare");
  const compare: TodayCompare = asked === "yesterday" || asked === "average" ? asked : "week";
  const at = new Date();
  const live = clockNow(at);
  const day = pickDay(q.get("day"), live.hour);
  const past = day === "yesterday";
  const date = past ? addDaysMYT(live.today, -1) : live.today;
  const hour = past ? 24 : live.hour, clock = past ? "24:00:00" : live.clock;
  try {
    const { allowed, picked } = await outletScope(user, q.get("outletId"));
    if (!picked.length) return NextResponse.json({ error: "No outlet to show" }, { status: 404 });
    const ref = todayRef(compare, date, past);
    const ids = picked.map((o) => o.id);
    const rosterOk = await hasModuleAccess(user, "hr:schedules");

    const [cells, refs, reviews, joined, shifts] = await Promise.all([
      salesCells(picked, date, date, { clock }),
      Promise.all(ref.days.map((d) => salesCells(picked, d, d, { clock }))),
      loadReviews(ids),
      loadJoined(date, ref.days, clock),
      rosterOk ? loadShifts(picked, date, at).catch((e) => { console.error("[today] shifts", e); return null; }) : null,
    ]);
    // A reference day with no sales (closed, or not open yet) is left out of the average.
    const traded = refs.filter((r) => r.length > 0);
    const n = Math.max(1, traded.length);
    const full = traded.flat();
    const early = full.filter((c) => c.early);
    const by = (cs: SalesCell[], f: (c: SalesCell) => boolean, over = 1) => sum(cs.filter(f), over);

    const body: TodayData = {
      at: at.toISOString(), day, date,
      scope: { all: picked.length > 1, outletId: picked.length === 1 ? picked[0].id : null, outlets: allowed.map((o) => ({ id: o.id, name: shortOutlet(o.name) })) },
      ref: { label: ref.label, short: ref.short },
      now: sum(cells), before: sum(early, n),
      line: dayLine(cells, full, n, hour),
      heading: past ? null : heading(sum(cells).sales, sum(early).sales, sum(full).sales),
      channels: CHANNELS.map((c) => ({
        ...c, now: by(cells, (x) => x.channel === c.key), before: by(early, (x) => x.channel === c.key, n),
        byOutlet: picked.map((o) => by(cells, (x) => x.channel === c.key && x.outletId === o.id).orders),
      })).filter((c) => c.key !== "other" || c.now.orders + c.before.orders > 0),
      outlets: picked.map((o) => ({ id: o.id, name: shortOutlet(o.name), now: by(cells, (x) => x.outletId === o.id), before: by(early, (x) => x.outletId === o.id, n) })),
      reviews, joined, shifts,
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("[today]", e);
    return NextResponse.json({ error: "Could not read today's numbers" }, { status: 500 });
  }
}

/** Google's own rating and count, saved every morning, and the replies waiting to be sent. */
async function loadReviews(outletIds: string[]): Promise<TodayData["reviews"]> {
  try {
    const [snaps, drafts] = await Promise.all([
      prisma.reviewDailySnapshot.findMany({
        where: { outletId: { in: outletIds }, snapshotDate: { gte: new Date(Date.now() - 8 * 86_400_000) } },
        select: { outletId: true, reviewCount: true, averageRating: true }, orderBy: { snapshotDate: "desc" },
      }),
      prisma.reviewReplyDraft.count({ where: { outletId: { in: outletIds }, status: "pending" } }),
    ]);
    const latest = new Map<string, (typeof snaps)[number]>();
    for (const s of snaps) if (!latest.has(s.outletId)) latest.set(s.outletId, s);
    const rated = [...latest.values()].filter((s) => s.averageRating != null && s.reviewCount > 0);
    const count = rated.reduce((a, s) => a + s.reviewCount, 0);
    return { rating: count ? rated.reduce((a, s) => a + (s.averageRating ?? 0) * s.reviewCount, 0) / count : null, count, drafts };
  } catch (e) {
    console.error("[today] reviews", e);
    return null;
  }
}

/** Members who joined that day, against the reference by the same time. Members join Celsius, not one outlet. */
async function loadJoined(today: string, refDays: string[], clock: string): Promise<TodayData["joined"]> {
  try {
    const count = (day: string, until: Date) =>
      prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM member_brands WHERE joined_at >= ${new Date(`${day}T00:00:00+08:00`)} AND joined_at < ${until}`.then((r) => r[0]?.n ?? 0);
    const [now, ...before] = await Promise.all([
      count(today, new Date(`${addDaysMYT(today, 1)}T00:00:00+08:00`)),
      ...refDays.map((d) => count(d, new Date(`${d}T${clock}+08:00`))),
    ]);
    return { now, before: before.reduce((a, b) => a + b, 0) / Math.max(1, before.length) };
  } catch (e) {
    console.error("[today] members", e);
    return null;
  }
}
