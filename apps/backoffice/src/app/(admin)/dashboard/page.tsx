"use client";

// Today, laid out like Gosamē Office's (owner, 30 Dec 2026: "today follow
// gosame"): twelve numbers against the day picked, sales through the day,
// shifts by outlet, order channels, outlet by outlet. What needs a decision is
// in the Inbox and Chats, not here. One request (GET /api/today) every two minutes.
import { useState } from "react";
import { DayLine } from "@/components/numbers/day-line";
import { DataTable, Failed, Legend, MoreLink, Panel, Tile, Tiles, Wait, WithDelta, pct0, pctDelta, ptsDelta, rm0, rm2, selectClass, whole } from "@/components/numbers/kit";
import { Shifts } from "@/components/numbers/shifts";
import { per, type Sum, type TodayCompare } from "@/lib/sales/math";
import { useFetch } from "@/lib/use-fetch";
import type { TodayData } from "@/app/api/today/route";

const spend = (s: Sum) => per(s.sales, s.orders);
const share = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);

export default function TodayPage() {
  const [outlet, setOutlet] = useState("all");
  const [compare, setCompare] = useState<TodayCompare>("week");
  const { data: d, error } = useFetch<TodayData>(`/api/today?outletId=${outlet}&compare=${compare}`, { refreshInterval: 120_000, revalidateOnFocus: true });
  const dow = new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Kuala_Lumpur", weekday: "long" });
  const date = new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Kuala_Lumpur", weekday: "long", day: "numeric", month: "long" });
  const time = d && new Date(d.at).toLocaleTimeString("en-US", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", minute: "2-digit" });
  const n = d?.now, b = d?.before, w = d?.ref.short ?? "";
  const ch = (k: string) => d?.channels.find((c) => c.key === k);
  const load = !d;

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pt-4 pb-10 md:px-8 md:pt-6">
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-heading text-[26px] font-bold leading-8 text-text max-md:sr-only">Today</h1>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-text-2">{date}{time && <span className="inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-2 text-[12px] font-medium leading-5 text-ok-text"><span aria-hidden className="size-1.5 rounded-full bg-ok" />Live, {time}</span>}</p>
        </div>
        <div className="flex gap-2">
          {(d?.scope.outlets.length ?? 2) > 1 && (
            <select value={outlet} onChange={(e) => setOutlet(e.target.value)} className={selectClass} aria-label="Outlet">
              <option value="all">All outlets</option>
              {d?.scope.outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          )}
          <select value={compare} onChange={(e) => setCompare(e.target.value as TodayCompare)} className={selectClass} aria-label="Compare with">
            <option value="week">Last {dow}</option>
            <option value="yesterday">Yesterday</option>
            <option value="average">Average {dow}</option>
          </select>
        </div>
      </div>

      <div className="flex flex-col gap-4">
        {error && <Failed>{d ? "Could not refresh. The numbers below are from the last time it worked." : "Could not read today's numbers. Check the connection and try again."}</Failed>}
        {!(error && !d) && (
          <Tiles label="Key numbers" count={12}>
            <Tile loading={load} label="Sales" value={rm0(n?.sales)} delta={n && b ? pctDelta(n.sales, b.sales) : null} note={`${w} ${rm0(b?.sales)}`} href="/sales/dashboard" />
            <Tile loading={load} label="Sales per order" value={rm2(n && spend(n))} delta={n && b ? pctDelta(spend(n), spend(b)) : null} note={`${w} ${rm2(b && spend(b))}`} href="/sales/dashboard" />
            <Tile loading={load} label="Orders" value={whole(n?.orders)} delta={n && b ? pctDelta(n.orders, b.orders) : null} note={`${w} ${whole(b?.orders)}`} href="/sales/dashboard" />
            {([["pos", "POS orders", `/pickup/orders?channel=pos&from=${d?.today ?? ""}`], ["qr", "Table QR orders", `/pickup/orders?channel=qr&from=${d?.today ?? ""}`], ["app", "Pickup app orders", `/pickup/orders?channel=pickup&from=${d?.today ?? ""}`], ["grab", "Grab orders", `/pickup/orders?channel=grab&from=${d?.today ?? ""}`]] as const).map(([k, label, href]) => (
              <Tile key={k} loading={load} label={label} value={whole(ch(k)?.now.orders)} delta={ch(k) ? pctDelta(ch(k)!.now.orders, ch(k)!.before.orders) : null} note={`${w} ${whole(ch(k)?.before.orders)}`} href={href} />
            ))}
            <Tile loading={load} label="Served in 15 min" value={pct0(n && share(n.fast, n.timed))} delta={n && b ? ptsDelta(share(n.fast, n.timed), share(b.fast, b.timed)) : null} note={n?.timed ? `Of ${whole(n.timed)} orders timed` : "No order timed yet"} href="/sales/dashboard?tab=customers" />
            <Tile loading={load} label="Google rating" value={d?.reviews?.rating != null ? d.reviews.rating.toFixed(1) : "–"} note={d?.reviews ? `${whole(d.reviews.count)} reviews` : "Could not read it"} href="/reviews" />
            <Tile loading={load} label="Reviews to answer" value={d?.reviews ? whole(d.reviews.drafts) : "–"} note={!d?.reviews ? "Could not read it" : d.reviews.drafts ? "Replies are written" : "All answered"} href="/reviews/feedback" />
            <Tile loading={load} label="Orders from members" value={pct0(n && share(n.memberOrders, n.orders))} delta={n && b ? ptsDelta(share(n.memberOrders, n.orders), share(b.memberOrders, b.orders)) : null} note={`${whole(n?.memberOrders)} of ${whole(n?.orders)} orders`} href="/loyalty/members" />
            <Tile loading={load} label="New members" value={d?.joined ? whole(d.joined.now) : "–"} delta={d?.joined ? pctDelta(d.joined.now, d.joined.before) : null} note={!d?.joined ? "Could not read it" : d.scope.all ? `${w} ${whole(d.joined.before)}` : "All outlets together"} href="/loyalty/members" />
          </Tiles>
        )}

        {!d && !error && <div className="grid gap-4 lg:grid-cols-2"><Wait className="h-80" /><Wait className="h-80" /></div>}
        {d && (
          <>
            <div className={"grid items-start gap-4 " + (d.shifts === null || d.shifts.length ? "lg:grid-cols-2" : "")}>
              <Panel title="Sales today" sub={d.heading != null ? `Heading for ${rm0(Math.round(d.heading / 10) * 10)} by closing` : d.now.orders ? "Too early to say where the day is heading" : "No orders yet today"} foot={<MoreLink href="/sales/dashboard">Open sales</MoreLink>}>
                <Legend items={[{ label: "Today", color: "var(--c1)" }, { label: d.ref.label, color: "var(--other)" }]} />
                <DayLine {...d.line} heading={d.heading} refLabel={d.ref.label} />
              </Panel>
              {d.shifts && d.shifts.length > 0 && <Shifts outlets={d.shifts} />}
            </div>
            <Panel title="Order channels" sub={`Changes are against ${d.ref.label.toLowerCase().replace(dow.toLowerCase(), dow)} by this time`}>
              <DataTable label="Order channels" cols={[{ label: "Channel" }, { label: "Orders", right: true }, { label: "Share", right: true }, { label: "Sales", right: true }, { label: "Sales per order", right: true }, ...(d.scope.all ? d.outlets.map((o) => ({ label: `${o.name} orders`, right: true })) : [])]}
                rows={d.channels.map((c) => [c.label, <WithDelta key="o" value={whole(c.now.orders)} d={pctDelta(c.now.orders, c.before.orders)} />, pct0(share(c.now.orders, d.now.orders)), rm0(c.now.sales), rm2(spend(c.now)), ...(d.scope.all ? c.byOutlet.map(whole) : [])])}
                total={["Total", whole(d.now.orders), d.now.orders ? "100%" : "–", rm0(d.now.sales), rm2(spend(d.now)), ...(d.scope.all ? d.outlets.map((o) => whole(o.now.orders)) : [])]} />
            </Panel>
            {d.scope.all && (
              <Panel title="Outlet by outlet" sub="Nilai and IOI Mall report once a week, so they are not here">
                <DataTable label="Outlet by outlet" cols={[{ label: "Outlet" }, { label: "Sales", right: true }, { label: "Orders", right: true }, { label: "Sales per order", right: true }, { label: "Served in 15 min", right: true }]}
                  rows={d.outlets.map((o) => [o.name, <WithDelta key="s" value={rm0(o.now.sales)} d={pctDelta(o.now.sales, o.before.sales)} />, <WithDelta key="o" value={whole(o.now.orders)} d={pctDelta(o.now.orders, o.before.orders)} />, rm2(spend(o.now)), pct0(share(o.now.fast, o.now.timed))])} />
              </Panel>
            )}
          </>
        )}
      </div>
    </div>
  );
}
