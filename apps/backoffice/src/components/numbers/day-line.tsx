"use client";

import { useState } from "react";
import { hour12, rm0 } from "@/components/numbers/kit";

/** Sales added up through the day: today (solid), where it is heading (dotted), the reference day (grey). */
export function DayLine({ from, now, before, heading, refLabel, day = "today" }: { day?: "today" | "yesterday"; from: number; now: number[]; before: number[]; heading: number | null; refLabel: string }) {
  const [at, setAt] = useState<number | null>(null);
  const n = before.length;
  const soFar = now[now.length - 1] ?? 0;
  const max = Math.max(1, soFar, heading ?? 0, ...before);
  const step = [250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000].find((s) => max / s <= 4) ?? 100000;
  const top = Math.ceil(max / step) * step;
  const x = (i: number) => (i / Math.max(1, n - 1)) * 100;
  const y = (v: number) => 100 - (v / top) * 100;
  const path = (a: number[]) => a.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(" ");
  const last = now.length - 1;
  const shown = at ?? last;
  return (
    <div>
      <div className="flex gap-2">
        <div className="relative w-9 shrink-0 text-right text-[11px] tabular-nums text-text-3" aria-hidden>
          {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => <span key={v} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(v)}%` }}>{v >= 1000 ? `${v / 1000}k` : v}</span>)}
        </div>
        <div className="relative h-52 min-w-0 flex-1" role="img" aria-label={`Sales ${day} ${rm0(soFar)}${heading ? `, heading for ${rm0(heading)}` : ""}. ${refLabel}, whole day: ${rm0(before[n - 1])}`} onMouseLeave={() => setAt(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden>
            {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => <line key={v} x1="0" x2="100" y1={y(v)} y2={y(v)} stroke="var(--grid)" vectorEffect="non-scaling-stroke" />)}
            <polyline points={path(before)} fill="none" stroke="var(--other)" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {heading != null && last >= 0 && last < n - 1 && <polyline points={`${x(last)},${y(soFar)} ${x(n - 1)},${y(heading)}`} fill="none" stroke="var(--c1)" strokeWidth="2" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />}
            <polyline points={path(now)} fill="none" stroke="var(--c1)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            {at != null && <line x1={x(at)} x2={x(at)} y1="0" y2="100" stroke="var(--line-ctl)" vectorEffect="non-scaling-stroke" />}
          </svg>
          {last >= 0 && <span aria-hidden className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface" style={{ left: `${x(last)}%`, top: `${y(soFar)}%`, background: "var(--c1)" }} />}
          <div className="absolute inset-0 flex">
            {before.map((_, i) => <span key={i} className="h-full flex-1" onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} />)}
          </div>
        </div>
      </div>
      <div className="relative ml-11 h-5 text-[11px] text-text-3" aria-hidden>
        {[0, 4, 8, 12, n - 1].map((i) => <span key={i} className={"absolute top-1 whitespace-nowrap " + (i === 0 ? "" : i === n - 1 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${x(i)}%` }}>{hour12(from + i)}</span>)}
      </div>
      {shown >= 0 && (
        <p className="mt-1 text-[13px] tabular-nums text-text-2">
          By the end of the {hour12(from + shown)} hour: {shown <= last && <>{day} <b className="font-semibold text-text">{rm0(now[shown])}</b>, </>}{refLabel.replace(/^(Last|Average|Yesterday)/, (x) => x.toLowerCase())} <b className="font-semibold text-text">{rm0(before[shown])}</b>
        </p>
      )}
    </div>
  );
}
