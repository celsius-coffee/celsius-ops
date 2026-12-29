"use client";

import { useState, type ReactNode } from "react";
import { addDaysMYT, dowMYT, endOfMonthMYT, startOfMonthMYT } from "@celsius/shared";
import { Chips, Columns, DataTable, Delta, Failed, Legend, MoreLink, Panel, Rows, Wait, WithDelta, hour12, kilo, pct0, pctDelta, ptsDelta, rm0, rm2, whole, type Bar, type Col, type DeltaInfo } from "@/components/numbers/kit";
import { CHANNELS, DAYS, dayMonth, listDays, monthName, nextWeek, per, rangeText, weeks, whyChanged, type DayTotal, type Point } from "@/lib/sales/math";
import { useFetch } from "@/lib/use-fetch";
import type { SalesAnalysis } from "@/app/api/sales/analysis/route";

type Props = { a: SalesAnalysis };
const RED = "var(--c1)", QUIET = "var(--line-2)";
const total = (xs: { sales: number }[]) => xs.reduce((s, x) => s + x.sales, 0);
const inRange = (t: DayTotal[], from: string, to: string) => t.filter((x) => x.day >= from && x.day <= to);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** channels that sold anything in either period */
const live = (a: SalesAnalysis) => CHANNELS.map((c, i) => ({ ...c, now: a.now.byChannel[i], before: a.before.byChannel[i] })).filter((c) => c.now.orders + c.before.orders > 0);
const yesterday = (a: SalesAnalysis) => addDaysMYT(a.today, -1);

// ─── Overview ────────────────────────────────────────────────────────────

function Trend({ a }: Props) {
  const [grain, setGrain] = useState<"day" | "week" | "month">("day");
  const { cur } = a.period;
  let bars: Bar[], sub: string;
  if (grain === "day") {
    const long = listDays(cur).length > 28 ? listDays(cur) : listDays({ from: addDaysMYT(cur.to, -27), to: cur.to });
    const days = long.filter((d) => d >= (a.trend[0]?.day ?? cur.from));
    const vals = days.map((d) => ({ d, s: total(inRange(a.trend, d, d)) }));
    const picked = vals.filter((v) => v.d >= cur.from && v.d <= cur.to && v.s > 0).map((v) => v.s);
    const mark = [Math.max(...picked), Math.min(...picked)];
    const every = Math.ceil(days.length / 14);
    bars = vals.map(({ d, s }, i) => {
      const on = d >= cur.from && d <= cur.to;
      return { key: d, label: i % every ? "" : String(Number(d.slice(8))), value: s, tip: `${DAYS[dowMYT(d)].slice(0, 3)} ${dayMonth(d)}: ${rm0(s)}${d === a.today ? " so far" : ""}`, color: on ? RED : QUIET, text: on && picked.length > 1 && picked.length < 15 && mark.includes(s) ? kilo(s) : undefined };
    });
    sub = `${rangeText(days[0] ?? cur.from, cur.to)}. The dates picked above are in red.`;
  } else if (grain === "week") {
    bars = weeks(a.trend, yesterday(a), 8).map((w, i, all) => ({ key: w.end, label: dayMonth(w.end), value: w.sales, text: kilo(w.sales), tip: `${rangeText(addDaysMYT(w.end, -6), w.end)}: ${rm0(w.sales)}`, color: i === all.length - 1 ? RED : QUIET }));
    sub = `Whole weeks, each ending on a ${DAYS[dowMYT(yesterday(a))]}`;
  } else {
    const months = [...new Set(a.trend.map((t) => t.day.slice(0, 7)))];
    bars = months.map((m, i) => { const s = total(a.trend.filter((t) => t.day.startsWith(m))); return { key: m, label: monthName(`${m}-01`), value: s, text: kilo(s), tip: `${monthName(`${m}-01`)}: ${rm0(s)}`, color: i === months.length - 1 ? RED : QUIET }; });
    sub = `${monthName(a.today)} is up to today`;
  }
  return (
    <Panel title="Sales by day, week and month" sub={sub} action={<Chips label="Group by" value={grain} onPick={setGrain} options={[{ key: "day", label: "Day" }, { key: "week", label: "Week" }, { key: "month", label: "Month" }]} />}>
      <Columns label={sub} bars={bars} height={220} />
    </Panel>
  );
}

function Node({ label, value, d, note }: { label: string; value: string; d: DeltaInfo; note?: string }) {
  return (
    <div className="min-w-0 rounded-ctl border border-line bg-raised px-3 py-2">
      <p className="text-[12px] text-text-2">{label}</p>
      <p className="flex flex-wrap items-center gap-x-1.5 font-semibold tabular-nums text-text">{value} <Delta d={d} /></p>
      {note && <p className="text-[12px] text-text-3">{note}</p>}
    </div>
  );
}

function Drivers({ a }: Props) {
  const { now: n, before: b } = a;
  const day = (x: number, g: { days: number }) => x / g.days;
  const spend = per(n.sales, n.orders), was = per(b.sales, b.orders);
  const d1 = (x: number) => x.toLocaleString("en-MY", { maximumFractionDigits: x < 20 ? 1 : 0 });
  return (
    <Panel title="What makes up sales, a day" sub="Sales = orders × what each order spends">
      <div className="grid gap-3 lg:grid-cols-[220px_minmax(0,1fr)_minmax(0,1fr)]">
        <Node label="Sales a day" value={rm0(day(n.sales, n))} d={pctDelta(day(n.sales, n), day(b.sales, b))} note={`Against ${a.period.prevLabel}`} />
        <div className="flex flex-col gap-2">
          <Node label="Orders a day" value={d1(day(n.orders, n))} d={pctDelta(day(n.orders, n), day(b.orders, b))} note={spend ? `10 more a day is about ${rm0(Math.round((10 * spend * 30) / 100) * 100)} a month` : undefined} />
          <div className="ml-4 grid grid-cols-2 gap-2">{live(a).map((c) => <Node key={c.key} label={c.label} value={d1(day(c.now.orders, n))} d={pctDelta(day(c.now.orders, n), day(c.before.orders, b))} />)}</div>
        </div>
        <div className="flex flex-col gap-2">
          <Node label="Sales per order" value={rm2(spend)} d={pctDelta(spend, was)} note={`RM1 more is about ${rm0(Math.round((day(n.orders, n) * 30) / 100) * 100)} a month`} />
          <div className="ml-4 grid grid-cols-2 gap-2">
            <Node label="Items per order" value={n.orders ? (n.items / n.orders).toFixed(2) : "–"} d={pctDelta(per(n.items, n.orders), per(b.items, b.orders))} />
            <Node label="Sales per item" value={rm2(per(n.sales, n.items))} d={pctDelta(per(n.sales, n.items), per(b.sales, b.items))} />
          </div>
        </div>
      </div>
    </Panel>
  );
}

function Why({ a }: Props) {
  if (!a.before.orders || !a.now.orders) return null;
  const steps = whyChanged(a.now, a.before);
  const parts = steps.map((s, i) => {
    const from = steps.slice(0, i).reduce((x, y) => x + y.amount, a.before.sales), to = from + s.amount;
    return { ...s, lo: Math.min(from, to), hi: Math.max(from, to) };
  });
  const all = [a.before.sales, a.now.sales, ...parts.map((p) => p.lo)];
  const min = Math.min(...all) * 0.97;
  const signed = (x: number) => `${x < 0 ? "−" : "+"}${kilo(Math.abs(x))}`;
  const bars: Bar[] = [
    { key: "before", label: a.period.short, value: a.before.sales, text: kilo(a.before.sales), tip: `${upper(a.period.prevLabel)}: ${rm0(a.before.sales)}`, color: "var(--text-2)" },
    ...parts.map((p) => ({ key: p.label, label: p.label, value: p.hi, base: p.lo, text: signed(p.amount), tip: `${p.label === "Spend" ? "What each order spent" : `${p.label} orders`}: ${p.amount < 0 ? "−" : "+"}${rm0(Math.abs(p.amount))}`, color: p.amount < 0 ? "var(--danger)" : "var(--ok)" })),
    { key: "now", label: "Now", value: a.now.sales, text: kilo(a.now.sales), tip: `Now: ${rm0(a.now.sales)}`, color: "var(--text-2)" },
  ];
  return (
    <Panel title="Why sales changed" sub="More or fewer orders by channel, then what each order spent, in RM" foot="The bars don't start at zero, so small changes can be seen.">
      <Columns label={`Sales went from ${rm0(a.before.sales)} to ${rm0(a.now.sales)}: ${steps.map((s) => `${s.label} ${signed(s.amount)}`).join(", ")}`} bars={bars} min={min} height={220} />
    </Panel>
  );
}

export function Overview({ a }: Props) {
  const { now: n, before: b } = a;
  const row = (label: string, x: number | null, y: number | null, f: (v: number | null) => string) => [label, f(x), f(y), <Delta key="d" d={pctDelta(x, y)} />];
  return (
    <>
      <Trend a={a} />
      <Drivers a={a} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Why a={a} />
        <Panel title="Side by side" sub={`Against ${a.period.prevLabel}`}>
          <DataTable label="Side by side" cols={[{ label: "" }, { label: "Now", right: true }, { label: a.period.short, right: true }, { label: "Change", right: true }]} rows={[
            row("Sales", n.sales, b.sales, rm0), row("Orders", n.orders, b.orders, whole), ...live(a).map((c) => row(`${c.label} orders`, c.now.orders, c.before.orders, whole)), row("Sales per order", per(n.sales, n.orders), per(b.sales, b.orders), rm2),
          ]} />
        </Panel>
      </div>
    </>
  );
}

// ─── Customers and hours ─────────────────────────────────────────────────

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/** first and last hour with sales in either period */
function hours(a: SalesAnalysis): number[] {
  const on = a.now.byHour.map((p, h) => ({ h, v: p.orders + a.before.byHour[h].orders })).filter((x) => x.v > 0).map((x) => x.h);
  const from = Math.min(8, ...on), to = Math.max(22, ...on);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

function Heat({ a }: Props) {
  const hs = hours(a);
  const max = Math.max(1, ...a.now.heat.flat());
  const step = (v: number) => (v <= 0 ? 0 : Math.min(5, 1 + Math.floor((v / max) * 5)));
  const fill = (s: number) => (s === 0 ? "var(--sunken)" : `color-mix(in oklab, var(--c1) ${s * 20 - 4}%, var(--surface))`);
  return (
    <Panel title="When it is busy" sub={`Sales an hour, ${a.scope.all ? "all outlets together" : a.picked[0]?.name}`} className="lg:col-span-2">
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Sales by weekday and hour">
        <table className="w-full min-w-[560px] border-separate border-spacing-[2px] text-[11px]">
          <thead><tr><td />{hs.map((h, i) => <th key={h} scope="col" className="font-normal text-text-3">{i % 2 ? "" : hour12(h)}</th>)}</tr></thead>
          <tbody>{WEEK.map((d, r) => (
            <tr key={d}><th scope="row" className="pr-2 text-left font-medium text-text-2">{d}</th>{hs.map((h) => <td key={h} title={`${d} ${hour12(h)}: ${rm0(a.now.heat[r][h])}`} className="h-7 rounded-[4px]" style={{ background: fill(step(a.now.heat[r][h])) }}><span className="sr-only">{rm0(a.now.heat[r][h])}</span></td>)}</tr>
          ))}</tbody>
        </table>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[12px] text-text-3">RM0 {[0, 1, 2, 3, 4, 5].map((s) => <span key={s} aria-hidden className="h-3 w-5 rounded-[3px]" style={{ background: fill(s) }} />)} {rm0(max)}</p>
    </Panel>
  );
}

/** Five steps that feed each other; the one that slipped most since the period before is marked. */
function Flywheel({ a }: Props) {
  const { now: n, before: b } = a;
  const fast = (g: typeof n) => (g.timed ? (g.fast / g.timed) * 100 : null);
  const mem = (g: typeof n) => (g.orders ? (g.memberOrders / g.orders) * 100 : null);
  const steps = [
    { l: "Served in 15 min", v: pct0(fast(n)), d: ptsDelta(fast(n), fast(b)), x: (fast(n) ?? 0) - (fast(b) ?? 0) },
    { l: "Orders from members", v: pct0(mem(n)), d: ptsDelta(mem(n), mem(b)), x: (mem(n) ?? 0) - (mem(b) ?? 0) },
    { l: "Members back in 30 days", v: pct0(a.back?.now), d: ptsDelta(a.back?.now ?? null, a.back?.before ?? null), x: (a.back?.now ?? 0) - (a.back?.before ?? 0) },
    { l: "Items per order", v: n.orders ? (n.items / n.orders).toFixed(2) : "–", d: pctDelta(per(n.items, n.orders), per(b.items, b.orders)), x: ((per(n.items, n.orders) ?? 0) / (per(b.items, b.orders) || 1) - 1) * 100 },
    { l: "Sales a day", v: rm0(n.sales / n.days), d: pctDelta(n.sales / n.days, b.sales / b.days), x: ((n.sales / n.days) / (b.sales / b.days || 1) - 1) * 100 },
  ];
  const worst = b.orders ? steps.slice(0, 4).reduce((m, s) => (s.d?.tone === "bad" && s.x < m.x ? s : m), { l: "", x: -0.5 }) : { l: "" };
  return (
    <Panel title="The Celsius flywheel" sub="Fast service brings members, members come back and buy more. Each step feeds the next." className="lg:col-span-2" foot={worst.l ? `${worst.l} slipped the most since ${a.period.prevLabel}, so start there.` : `No step slipped since ${a.period.prevLabel}.`}>
      <ol className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {steps.map((s, i) => (
          <li key={s.l} className={"rounded-ctl border bg-raised px-3 py-2 " + (s.l === worst.l ? "border-warn" : "border-line")}>
            <p className="text-[12px] text-text-2">{i + 1}. {s.l}</p>
            <p className="flex flex-wrap items-center gap-x-1.5 font-semibold tabular-nums text-text">{s.v} <Delta d={s.d} /></p>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export function Customers({ a }: Props) {
  const { now: n, before: b } = a;
  const hs = hours(a);
  const rest = { orders: n.orders - n.memberOrders, sales: n.sales - n.memberSales };
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Heat a={a} />
      <Panel title="Sales by hour" sub="An average day">
        <Legend items={[{ label: "Now", color: RED }, { label: upper(a.period.prevLabel), color: QUIET }]} />
        <Columns label="Sales by hour, an average day" bars={hs.map((h, i) => { const v = n.byHour[h].sales / n.days, g = b.byHour[h].sales / b.days; return { key: String(h), label: i % 3 ? "" : hour12(h), value: v, ghost: g, tip: `${hour12(h)}: ${rm0(v)}, before ${rm0(g)}` }; })} />
      </Panel>
      <Panel title="Where orders come from" sub={rangeText(a.period.cur.from, a.period.cur.to)}>
        <Rows rows={live(a).map((c) => ({ label: c.label, value: c.now.orders, text: `${whole(c.now.orders)} · ${pct0(n.orders ? (c.now.orders / n.orders) * 100 : 0)}` }))} />
      </Panel>
      <Panel title="Members and everyone else" className="lg:col-span-2" sub={a.back?.now != null ? `${pct0(a.back.now)} of members who ordered in the month before ordered again in the last 30 days` : undefined} foot={<MoreLink href="/loyalty/members">Open customers</MoreLink>}>
        <DataTable label="Members and everyone else" cols={[{ label: "" }, { label: "Orders", right: true }, { label: "Share", right: true }, { label: "Sales", right: true }, { label: "Sales per order", right: true }]} rows={[
          ["Members", whole(n.memberOrders), pct0(n.orders ? (n.memberOrders / n.orders) * 100 : null), rm0(n.memberSales), rm2(per(n.memberSales, n.memberOrders))],
          ["Not members", whole(rest.orders), pct0(n.orders ? (rest.orders / n.orders) * 100 : null), rm0(rest.sales), rm2(per(rest.sales, rest.orders))],
        ]} />
      </Panel>
      <Flywheel a={a} />
    </div>
  );
}

// ─── Spend and menu ──────────────────────────────────────────────────────

type Report = { rows: Record<string, string | number>[]; total: Record<string, string | number> | null };
const report = (a: SalesAnalysis, kind: string, r: { from: string; to: string }) => `/api/sales/reports?report=${kind}&from=${r.from}&to=${r.to}&outletId=${a.scope.outletId ?? "all"}`;
const num = (v: string | number | undefined) => Number(v ?? 0);

export function SpendAndMenu({ a }: Props) {
  const [all, setAll] = useState(false);
  const { data: items, error } = useFetch<Report>(report(a, "product", a.period.cur));
  const { data: was } = useFetch<Report>(report(a, "product", a.period.prev));
  const { data: pay, error: payError } = useFetch<Report>(report(a, "payment", a.period.cur));
  const before = new Map(was?.rows.map((r) => [r.name, num(r.qty)]));
  const rows = items?.rows.filter((r) => num(r.qty) > 0) ?? [];
  const shown = all ? rows : rows.slice(0, 15);
  const all$ = rows.reduce((s, r) => s + num(r.netSales), 0);
  const g = a.given;
  const given: [string, string, number][] = g ? [["Rewards claimed", "Free items and money off from points and vouchers", g.rewards], ["Member discounts", "Silver, Gold and Platinum", g.members], ["Staff and Black Card", "Staff 30% off, Black Card 50% off", g.staff], ["Offers", "Combos and codes", g.offers]] : [];
  const away = given.reduce((s, x) => s + x[2], 0);
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Panel title="Menu sold" className="lg:col-span-2" sub="Sales after discounts. What is left is after ingredients, from each recipe." foot={<MoreLink href="/inventory/menus">Open recipes</MoreLink>}>
        {error ? <Failed>Could not read the items sold.</Failed> : !items ? <Wait className="h-72" /> : (
          <>
            <DataTable label="Menu sold" cols={[{ label: "Item" }, { label: "Sold", right: true }, { label: "Sales", right: true }, { label: "Share", right: true }, { label: "Left after ingredients", right: true }]}
              rows={shown.map((r) => [
                <span key="n" className="block max-w-40 md:max-w-none"><span className="block">{r.name}</span><span className="block text-[12px] text-text-3">{r.category}</span></span>,
                <WithDelta key="q" value={whole(num(r.qty))} d={a.period.live && a.period.key === "today" ? null : was ? pctDelta(num(r.qty), before.get(r.name) ?? 0) : null} />,
                rm0(num(r.netSales)), `${(all$ ? (num(r.netSales) / all$) * 100 : 0).toFixed(1)}%`,
                num(r.cogs) > 0 ? pct0(num(r.gpPct)) : <span key="g" className="text-text-3">No recipe cost</span>,
              ])} />
            {rows.length > 15 && <button type="button" onClick={() => setAll(!all)} className="mt-2 min-h-8 text-[13px] font-medium text-brand-text hover:underline max-md:min-h-11">{all ? "Show the top 15" : `Show all ${rows.length} items`}</button>}
          </>
        )}
      </Panel>
      <Panel title="How customers paid" sub={rangeText(a.period.cur.from, a.period.cur.to)}>
        {payError ? <Failed>Could not read the payments.</Failed> : !pay ? <Wait className="h-40" /> : <Rows rows={pay.rows.map((r) => ({ label: String(r.method), value: num(r.totalSales), text: `${rm0(num(r.totalSales))} · ${pct0(num(r.sharePct))}` }))} />}
      </Panel>
      <Panel title="Given away" sub="Discounts on the orders in these dates">
        {!g ? <Failed>Could not read the discounts.</Failed> : (
          <DataTable label="Given away" cols={[{ label: "What" }, { label: "Amount", right: true }, { label: "Of sales", right: true }]}
            rows={given.map(([l, s, v]) => [<span key="l"><span className="block">{l}</span><span className="block text-[12px] text-text-3">{s}</span></span>, rm0(v), a.now.sales ? `${((v / a.now.sales) * 100).toFixed(1)}%` : "–"])}
            total={["Total", rm0(away), a.now.sales ? `${((away / a.now.sales) * 100).toFixed(1)}%` : "–"]} />
        )}
      </Panel>
    </div>
  );
}

// ─── Growth ──────────────────────────────────────────────────────────────

const outletRows = (a: SalesAnalysis) => a.picked.map((o, i) => {
  const n = a.now.byOutlet[i], b = a.before.byOutlet[i];
  return [o.name, <WithDelta key="s" value={rm0(n.sales)} d={pctDelta(n.sales, b.sales)} />, rm0(b.sales), <WithDelta key="o" value={whole(n.orders)} d={pctDelta(n.orders, b.orders)} />, rm2(per(n.sales, n.orders)), rm0(n.sales / a.now.days)];
});
const outletCols = (a: SalesAnalysis): Col[] => [{ label: "Outlet" }, { label: "Sales", right: true }, { label: a.period.short, right: true }, { label: "Orders", right: true }, { label: "Sales per order", right: true }, { label: "Sales a day", right: true }];

export function Growth({ a }: Props) {
  const wk = weeks(a.trend, yesterday(a), 9);
  const growth = wk.slice(1).map((w, i) => ({ ...w, g: wk[i].sales > 0 ? (w.sales / wk[i].sales - 1) * 100 : null }));
  const span = Math.max(1, ...growth.map((x) => Math.abs(x.g ?? 0)));
  const next = nextWeek(a.trend, a.today);
  const mStart = startOfMonthMYT(a.today), mEnd = endOfMonthMYT(a.today);
  const soFar = total(inRange(a.trend, mStart, yesterday(a)));
  const left = listDays({ from: a.today, to: mEnd });
  const todayGuess = nextWeek(a.trend, yesterday(a))[0]?.sales ?? 0;
  const ends = left.length <= 8 ? soFar + left.reduce((s, d) => s + (d === a.today ? Math.max(todayGuess, total(inRange(a.trend, d, d))) : next.find((x) => x.day === d)?.sales ?? 0), 0) : null;
  const byDay = new Map<string, number>();
  for (const t of a.trend) if (t.day < a.today) byDay.set(t.day, (byDay.get(t.day) ?? 0) + t.sales);
  const bestDay = [...byDay].reduce((m, x) => (x[1] > m[1] ? x : m), ["", 0] as [string, number]);
  const bestWeek = weeks(a.trend, yesterday(a), Math.max(1, Math.floor(byDay.size / 7))).reduce((m, x) => (x.sales > m.sales ? x : m), { end: "", sales: 0 });
  const months = [...new Set([...byDay.keys()].map((d) => d.slice(0, 7)))].map((m) => ({ m, s: total(a.trend.filter((t) => t.day.startsWith(m))) }));
  const bestMonth = months.reduce((m, x) => (x.s > m.s ? x : m), { m: "", s: 0 });
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Panel title="Growth, week by week" sub="Each whole week against the one before">
        <div role="img" aria-label={growth.map((w) => `Week ending ${dayMonth(w.end)}: ${w.g == null ? "no sales before" : `${w.g.toFixed(1)}%`}`).join(", ")} className="flex h-[200px] gap-1.5">
          {growth.map((w) => {
            const g = w.g ?? 0, h = (Math.abs(g) / span) * 38;
            return (
              <div key={w.end} title={`Week ending ${dayMonth(w.end)}: ${rm0(w.sales)}`} className="flex min-w-0 flex-1 flex-col">
                <div className="relative flex-1">
                  <span className="absolute inset-x-0 top-1/2 h-px bg-line-2" />
                  <span className="absolute inset-x-0" style={{ height: `${h}%`, background: g < 0 ? "var(--danger)" : "var(--ok)", ...(g < 0 ? { top: "50%", borderRadius: "0 0 4px 4px" } : { bottom: "50%", borderRadius: "4px 4px 0 0" }) }} />
                  <span className="absolute inset-x-[-8px] text-center text-[11px] tabular-nums text-text-2" style={g < 0 ? { top: `calc(${50 + h}% + 2px)` } : { bottom: `calc(${50 + h}% + 2px)` }}>{w.g == null ? "–" : `${g < 0 ? "−" : "+"}${Math.abs(g).toFixed(0)}%`}</span>
                </div>
                <span className="whitespace-nowrap text-center text-[11px] text-text-3">{dayMonth(w.end)}</span>
              </div>
            );
          })}
        </div>
      </Panel>
      <Panel title="The next 7 days" sub={`A forecast from the last four of each weekday, the newest counted most.${ends != null ? ` ${monthName(a.today)} should end at about ${rm0(Math.round(ends / 100) * 100)}.` : ""}`}>
        <Columns label="Forecast for the next 7 days" bars={next.map((x) => ({ key: x.day, label: `${DAYS[dowMYT(x.day)].slice(0, 3)} ${Number(x.day.slice(8))}`, value: x.sales, text: kilo(x.sales), tip: `${DAYS[dowMYT(x.day)]} ${dayMonth(x.day)}: about ${rm0(x.sales)}`, color: "color-mix(in oklab, var(--c1) 45%, var(--surface))" }))} />
      </Panel>
      <Panel title="Every outlet" className="lg:col-span-2" sub={`Against ${a.period.prevLabel}`} foot="Nilai and IOI Mall report once a week, so they are not in these numbers.">
        <DataTable label="Every outlet" cols={outletCols(a)} rows={outletRows(a)} />
      </Panel>
      <Panel title="Our own best" className="lg:col-span-2" sub={`Since ${dayMonth(a.trend[0]?.day ?? a.today)}`}>
        <DataTable label="Our own best" cols={[{ label: "" }, { label: "When" }, { label: "Sales", right: true }]} rows={[
          ["Best day", bestDay[0] ? `${DAYS[dowMYT(bestDay[0])]}, ${dayMonth(bestDay[0])}` : "–", rm0(bestDay[1])],
          ["Best week", bestWeek.end ? rangeText(addDaysMYT(bestWeek.end, -6), bestWeek.end) : "–", rm0(bestWeek.sales)],
          ["Best month", bestMonth.m ? monthName(`${bestMonth.m}-01`) : "–", rm0(bestMonth.s)],
        ]} />
      </Panel>
    </div>
  );
}

// ─── Table ───────────────────────────────────────────────────────────────

const BY = ["Day", "Hour", "Item", "Outlet", "Channel", "Payment"] as const;
type By = (typeof BY)[number];
type Sheet = { cols: Col[]; csv: (string | number)[][]; rows: ReactNode[][]; total?: ReactNode[] };

export function SalesTable({ a }: Props) {
  const [by, setBy] = useState<By>("Day");
  const kind = by === "Item" ? "product" : by === "Payment" ? "payment" : null;
  const { data, error } = useFetch<Report>(kind ? report(a, kind, a.period.cur) : null);
  const { now: n, before: b } = a;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const share = (v: number, t: number) => (t ? `${((v / t) * 100).toFixed(1)}%` : "–");
  const line = (label: string, p: Point): { row: ReactNode[]; csv: (string | number)[] } => ({ row: [label, rm0(p.sales), whole(p.orders), rm2(per(p.sales, p.orders)), share(p.sales, n.sales)], csv: [label, r2(p.sales), p.orders, r2(per(p.sales, p.orders) ?? 0), r2(n.sales ? (p.sales / n.sales) * 100 : 0)] });
  const std = (first: string, ls: ReturnType<typeof line>[]): Sheet => ({ cols: [{ label: first }, { label: "Sales", right: true }, { label: "Orders", right: true }, { label: "Sales per order", right: true }, { label: "Share", right: true }], rows: ls.map((l) => l.row), csv: ls.map((l) => l.csv), total: ["Total", rm0(n.sales), whole(n.orders), rm2(per(n.sales, n.orders)), "100%"] });
  let sheet: Sheet | null;
  if (by === "Day") sheet = std("Day", n.byDay.map((p) => line(`${DAYS[dowMYT(p.key)].slice(0, 3)} ${dayMonth(p.key)}`, p)));
  else if (by === "Hour") sheet = std("Hour", hours(a).map((h) => line(`${hour12(h)} to ${hour12(h + 1)}`, n.byHour[h])));
  else if (by === "Channel") sheet = std("Channel", live(a).map((c) => line(c.label, c.now)));
  else if (by === "Outlet") sheet = { cols: outletCols(a), rows: outletRows(a), csv: a.picked.map((o, i) => [o.name, r2(n.byOutlet[i].sales), r2(b.byOutlet[i].sales), n.byOutlet[i].orders, r2(per(n.byOutlet[i].sales, n.byOutlet[i].orders) ?? 0), r2(n.byOutlet[i].sales / n.days)]) };
  else if (!data) sheet = null;
  else if (by === "Item") {
    const t = data.rows.reduce((s, r) => s + num(r.netSales), 0);
    sheet = { cols: [{ label: "Item" }, { label: "Group" }, { label: "Sold", right: true }, { label: "Sales", right: true }, { label: "Share", right: true }], rows: data.rows.map((r) => [r.name, r.category, whole(num(r.qty)), rm0(num(r.netSales)), share(num(r.netSales), t)]), csv: data.rows.map((r) => [r.name, r.category, num(r.qty), num(r.netSales), r2(t ? (num(r.netSales) / t) * 100 : 0)]), total: ["Total", "", whole(num(data.total?.qty)), rm0(t), "100%"] };
  } else sheet = { cols: [{ label: "Paid by" }, { label: "Payments", right: true }, { label: "Amount", right: true }, { label: "Share", right: true }], rows: data.rows.map((r) => [r.method, whole(num(r.transactions)), rm0(num(r.totalSales)), pct0(num(r.sharePct))]), csv: data.rows.map((r) => [r.method, num(r.transactions), num(r.totalSales), num(r.sharePct)]) };

  const download = () => {
    if (!sheet) return;
    // A cell starting with = + - @ would run as a formula in a spreadsheet.
    const cell = (v: string | number) => { const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const text = [sheet.cols.map((c) => c.label), ...sheet.csv].map((r) => r.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv" }));
    const el = document.createElement("a");
    el.href = url; el.download = `sales-by-${by.toLowerCase()}-${a.period.cur.from}-to-${a.period.cur.to}.csv`; el.click();
    URL.revokeObjectURL(url);
  };
  return (
    <Panel title={`Sales by ${by.toLowerCase()}`} sub={rangeText(a.period.cur.from, a.period.cur.to)} action={<button type="button" onClick={download} disabled={!sheet} className="h-8 rounded-ctl border border-line px-3 text-[13px] font-medium text-text hover:bg-raised disabled:opacity-50 max-md:h-11">Download</button>}>
      <div className="mb-3"><Chips label="Group by" value={by} onPick={setBy} options={BY.map((k) => ({ key: k, label: k }))} /></div>
      {error ? <Failed>Could not read this table.</Failed> : !sheet ? <Wait className="h-72" /> : <DataTable label={`Sales by ${by.toLowerCase()}`} cols={sheet.cols} rows={sheet.rows} total={sheet.total} />}
    </Panel>
  );
}
