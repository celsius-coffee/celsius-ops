"use client";

// Once the shift's end has passed and the person is still clocked in, every
// screen except Today and the clock itself says so, one tap from Clock out.
// About 1 in 6 shifts was closed by the system because nobody clocked out
// (Dec 2026), mostly closers finishing a checklist after 11 PM.

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Clock } from "lucide-react";
import type { TodayData } from "@/components/today-shift-card";
import { clock12, momentOf, progressOf } from "@/lib/today-moment";

export function ClockOutReminder() {
  const path = usePathname();
  const quiet = path === "/home" || path.startsWith("/hr/clock");
  const [data, setData] = useState<TodayData | null>(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (quiet) return;
    let live = true;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      setNow(new Date());
      fetch("/api/hr/today")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (live && d) setData(d); })
        .catch(() => {});
    };
    load();
    const tick = setInterval(load, 5 * 60_000);
    document.addEventListener("visibilitychange", load);
    return () => { live = false; clearInterval(tick); document.removeEventListener("visibilitychange", load); };
  }, [quiet]);

  if (quiet || !data?.clockedInAt) return null;
  const m = momentOf({ now, clockedInAt: data.clockedInAt, shifts: data.shifts, lastOut: data.lastOut });
  if (m.moment !== "on" || !m.shift?.end || progressOf(m.shift, now).left > 0) return null;

  return (
    <Link href="/hr/clock" className="flex min-h-12 items-center gap-2 bg-ink px-4 py-2 text-sm text-on-ink">
      <Clock className="h-4 w-4 shrink-0" />
      <span className="flex-1">Your shift ended at {clock12(m.shift.end)}</span>
      <span className="font-semibold">Clock out</span>
    </Link>
  );
}
