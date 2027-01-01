"use client";

// Today's shift card: the top of Today, and it changes with the moment
// (lib/today-moment.ts, ported from Gosamē's Staff app, 23 Dec 2026).
//   before  the shift's times and place, "Starts in 50 min", Clock in
//   on      time left with a progress bar, "In at 2:56 PM · ends 11:00 PM", Clock out
//   after   "Thank you" with the next shift, and the shift summary
//   off     "Rest well" with the next shift

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Clock, Moon, Sparkles } from "lucide-react";
import {
  clock12,
  clock12At,
  dayLabel,
  duration,
  momentOf,
  progressOf,
  shiftRange,
  startsLine,
  type MomentShift,
} from "@/lib/today-moment";

export type TodayData = {
  clockedInAt: string | null;
  lastOut: string | null;
  shifts: MomentShift[];
};

function nextLine(next: MomentShift | null, now: Date): string {
  if (!next) return "No next shift on the roster yet";
  const where = next.outletName ? ` · ${next.outletName}` : "";
  return `Next: ${dayLabel(next.date, now)}, ${shiftRange(next)}${where}`;
}

export function TodayShiftCard() {
  const [data, setData] = useState<TodayData | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let live = true;
    const load = () =>
      fetch("/api/hr/today")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (live && d) setData(d); })
        .catch(() => {});
    load();
    // the minute ticks; the data comes back when the app comes back
    const tick = setInterval(() => setNow(new Date()), 30_000);
    const onShow = () => { if (document.visibilityState === "visible") { setNow(new Date()); load(); } };
    document.addEventListener("visibilitychange", onShow);
    return () => { live = false; clearInterval(tick); document.removeEventListener("visibilitychange", onShow); };
  }, []);

  if (!data) {
    return <div className="h-[104px] animate-pulse rounded-card border border-line bg-surface" aria-hidden />;
  }

  const m = momentOf({ now, clockedInAt: data.clockedInAt, shifts: data.shifts, lastOut: data.lastOut });

  if (m.moment === "on") {
    const p = m.shift ? progressOf(m.shift, now) : null;
    const ends = m.shift?.end ? ` · ends ${clock12(m.shift.end)}` : "";
    const over = p && p.left === 0;
    // Past the end: as loud as Clock in, because forgetting it costs a correction.
    if (over) {
      return (
        <Link href="/hr/clock" className="block rounded-card border border-ink bg-ink px-4 py-4 text-on-ink transition active:opacity-90">
          <div className="flex items-center gap-3">
            <Clock className="h-7 w-7 shrink-0 text-on-ink" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-on-ink/75">{m.shift?.end ? `Your shift ended at ${clock12(m.shift.end)}` : "Your shift has ended"}</p>
              <p className="text-[22px] font-semibold leading-7">Clock out</p>
              <p className="text-[12px] text-on-ink/75 tabular-nums">In at {clock12At(data.clockedInAt!)}</p>
            </div>
            <ArrowRight className="h-5 w-5 shrink-0 text-on-ink" />
          </div>
        </Link>
      );
    }
    return (
      <Link href="/hr/clock" className="block rounded-card border border-ok/30 bg-ok-soft px-4 py-4 transition active:opacity-90">
        <div className="flex items-center gap-3">
          <Clock className="h-7 w-7 shrink-0 text-ok-text" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-ok-text">On shift{m.shift?.outletName ? ` · ${m.shift.outletName}` : ""}</p>
            <p className="text-[22px] font-semibold leading-7 text-text">
              {p ? `${duration(p.left)} left` : `In for ${duration(now.getTime() - Date.parse(data.clockedInAt!))}`}
            </p>
            <p className="text-[12px] text-text-2 tabular-nums">
              In at {clock12At(data.clockedInAt!)}{ends}
            </p>
            {p && (
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface">
                <div className="h-full bg-ok transition-all" style={{ width: `${Math.round(p.done * 100)}%` }} />
              </div>
            )}
          </div>
          <span className="shrink-0 text-[13px] font-semibold text-ok-text">Clock out</span>
        </div>
      </Link>
    );
  }

  if (m.moment === "before" && m.shift) {
    const s = m.shift;
    const late = Date.parse(`${s.date}T${s.start.slice(0, 5)}:00+08:00`) < now.getTime();
    return (
      <Link href="/hr/clock" className="block rounded-card border border-ink bg-ink px-4 py-4 text-on-ink transition active:opacity-90">
        <div className="flex items-center gap-3">
          <Clock className="h-7 w-7 shrink-0 text-on-ink" />
          <div className="min-w-0 flex-1">
            <p className={"text-[13px] " + (late ? "font-semibold text-on-ink" : "text-on-ink/75")}>
              {startsLine(s, now)}
            </p>
            <p className="text-[22px] font-semibold leading-7">Clock in</p>
            <p className="text-[12px] text-on-ink/75 tabular-nums">
              {shiftRange(s)}{s.outletName ? ` · ${s.outletName}` : ""}
            </p>
          </div>
          <ArrowRight className="h-5 w-5 shrink-0 text-on-ink" />
        </div>
      </Link>
    );
  }

  if (m.moment === "after") {
    return (
      <Link href="/shift-done" className="block rounded-card border border-line bg-surface px-4 py-4 transition active:opacity-90">
        <div className="flex items-center gap-3">
          <Sparkles className="h-7 w-7 shrink-0 text-text-2" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] text-text-2">Shift done{data.lastOut ? ` at ${clock12At(data.lastOut)}` : ""}</p>
            <p className="text-[22px] font-semibold leading-7 text-text">Thank you</p>
            <p className="text-[12px] text-text-2 tabular-nums">{nextLine(m.next, now)}</p>
          </div>
          <ArrowRight className="h-5 w-5 shrink-0 text-text-2" />
        </div>
      </Link>
    );
  }

  // off: no shift today. Clock in stays one tap away for a shift not on the roster.
  return (
    <div className="rounded-card border border-line bg-surface px-4 py-4">
      <div className="flex items-center gap-3">
        <Moon className="h-7 w-7 shrink-0 text-text-2" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] text-text-2">No shift today</p>
          <p className="text-[22px] font-semibold leading-7 text-text">Rest well</p>
          <p className="text-[12px] text-text-2 tabular-nums">{nextLine(m.next, now)}</p>
        </div>
        <Link href="/hr/clock" className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-[13px] font-medium text-text">
          Clock in
        </Link>
      </div>
    </div>
  );
}
