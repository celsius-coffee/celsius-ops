"use client";

// Sales, laid out like Gosamē Office's (owner, 30 Dec 2026: "sales also"): six
// numbers against the period before, then five tabs. The numbers come added up
// from GET /api/sales/analysis; items and payments from /api/sales/reports,
// read only when their tab is open.
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DateRangePicker } from "@/components/date-range-picker";
import { Failed, Tile, Tiles, Wait, pct0, pctDelta, ptsDelta, rm0, rm2, selectClass, whole } from "@/components/numbers/kit";
import { SALES_PERIODS, per, rangeText, type SalesPeriod } from "@/lib/sales/math";
import { useFetch } from "@/lib/use-fetch";
import type { SalesAnalysis } from "@/app/api/sales/analysis/route";
import { Customers, Growth, Overview, SpendAndMenu, SalesTable } from "./tabs";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "customers", label: "Customers and hours" },
  { key: "menu", label: "Spend and menu" },
  { key: "growth", label: "Growth" },
  { key: "table", label: "Table" },
] as const;

export default function SalesPage() {
  return <Suspense fallback={<Wait className="m-4 h-64 md:m-8" />}><Sales /></Suspense>;
}

function Sales() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = TABS.find((t) => t.key === params.get("tab"))?.key ?? "overview";
  const period: SalesPeriod = SALES_PERIODS.find((p) => p.key === params.get("period"))?.key ?? "last7";
  const outlet = params.get("outletId") ?? "all";
  const [today] = useState(() => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10));
  const from = params.get("from") ?? today, to = params.get("to") ?? today;
  // Filters live in the address, so Back and a shared link keep them.
  const href = (next: Record<string, string>) => {
    const q = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) q.set(k, v);
    if (q.get("period") !== "custom") { q.delete("from"); q.delete("to"); }
    return `/sales/dashboard?${q}`;
  };
  const go = (next: Record<string, string>) => router.replace(href(next), { scroll: false });
  const query = new URLSearchParams({ period, outletId: outlet, ...(period === "custom" ? { from, to } : {}) });
  const { data: a, error } = useFetch<SalesAnalysis>(`/api/sales/analysis?${query}`, { refreshInterval: period === "today" ? 120_000 : 0 });
  const n = a?.now, b = a?.before, w = a?.period.short ?? "";
  const load = !a;
  const member = (x?: { memberOrders: number; orders: number }) => (x && x.orders ? (x.memberOrders / x.orders) * 100 : null);

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pt-4 pb-10 md:px-8 md:pt-6">
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-heading text-[26px] font-bold leading-8 text-text max-md:sr-only">Sales</h1>
          <p className="min-h-5 text-sm text-text-2">{a && `${rangeText(a.period.cur.from, a.period.cur.to)}, against ${a.period.prevLabel}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(a?.scope.outlets.length ?? 2) > 1 && (
            <select value={outlet} onChange={(e) => go({ outletId: e.target.value })} className={selectClass} aria-label="Outlet">
              <option value="all">All outlets</option>
              {a?.scope.outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          <select value={period} onChange={(e) => go({ period: e.target.value, ...(e.target.value === "custom" ? { from: a?.period.cur.from ?? today, to: a?.period.cur.to ?? today } : {}) })} className={selectClass} aria-label="Dates">
            {SALES_PERIODS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          {period === "custom" && <DateRangePicker start={from} end={to} onChange={(x, y) => go({ period: "custom", from: x, to: y })} />}
        </div>
      </div>

      <div className="flex flex-col gap-4">
        {error && <Failed>{a ? "Could not refresh. The numbers below are from the last time it worked." : "Could not read the sales. Check the connection, or pick shorter dates."}</Failed>}
        {!(error && !a) && (
          <Tiles label="Key numbers" count={6}>
            <Tile loading={load} label="Sales" value={rm0(n?.sales)} delta={n && b ? pctDelta(n.sales, b.sales) : null} note={`${w} ${rm0(b?.sales)}`} />
            <Tile loading={load} label="Orders" value={whole(n?.orders)} delta={n && b ? pctDelta(n.orders, b.orders) : null} note={`${w} ${whole(b?.orders)}`} />
            <Tile loading={load} label="Sales per order" value={rm2(n && per(n.sales, n.orders))} delta={n && b ? pctDelta(per(n.sales, n.orders), per(b.sales, b.orders)) : null} note={`${w} ${rm2(b && per(b.sales, b.orders))}`} />
            <Tile loading={load} label="Sales per open hour" value={rm0(n && per(n.sales, n.openHours))} delta={n && b ? pctDelta(per(n.sales, n.openHours), per(b.sales, b.openHours)) : null} note="Each outlet, hours with orders" />
            <Tile loading={load} label="Items per order" value={n && n.orders ? (n.items / n.orders).toFixed(2) : "–"} delta={n && b ? pctDelta(per(n.items, n.orders), per(b.items, b.orders)) : null} note={`${w} ${b && b.orders ? (b.items / b.orders).toFixed(2) : "–"}`} />
            <Tile loading={load} label="Orders from members" value={pct0(member(n))} delta={ptsDelta(member(n), member(b))} note={`${w} ${pct0(member(b))}`} />
          </Tiles>
        )}

        <nav aria-label="Sales views" className="scrollbar-none -mx-4 flex overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0">
          {TABS.map((t) => (
            <Link key={t.key} href={href({ tab: t.key })} replace scroll={false} aria-current={t.key === tab ? "page" : undefined}
              className={"-mb-px flex h-10 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-[13px] max-md:h-11 max-md:text-[15px] " + (t.key === tab ? "border-text font-semibold text-text" : "border-transparent text-text-2 hover:text-text")}>
              {t.label}
            </Link>
          ))}
        </nav>

        {!a && !error && <Wait className="h-96" />}
        {a && (n!.orders === 0 && b!.orders === 0 ? (
          <p className="rounded-card border border-line bg-surface p-6 text-sm text-text-2">No sales in these dates. Pick other dates to look back.</p>
        ) : tab === "customers" ? <Customers a={a} /> : tab === "menu" ? <SpendAndMenu a={a} /> : tab === "growth" ? <Growth a={a} /> : tab === "table" ? <SalesTable a={a} /> : <Overview a={a} />)}
      </div>
    </div>
  );
}
