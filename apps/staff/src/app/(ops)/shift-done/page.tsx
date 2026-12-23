"use client";

// Shift done: where clocking out lands (ported from Gosamē's Staff app,
// 23 Dec 2026). The shift, a thank you, what counted, and the next shift.
// No hours or ringgit: pay sits behind the private unlock on Payslips.

import Link from "next/link";
import { CheckCircle2, Clock, ClipboardCheck, CalendarDays } from "lucide-react";
import { useFetch } from "@/lib/use-fetch";
import { PageHeader } from "@/components/page-header";
import { FetchError } from "@/components/fetch-error";
import { clock12At, dayLabel, momentOf, shiftRange, type MomentShift } from "@/lib/today-moment";

type Today = {
  name: string | null;
  clockedInAt: string | null;
  lastOut: string | null;
  shifts: MomentShift[];
  done: null | {
    clockIn: string;
    clockOut: string;
    outletName: string | null;
    lateMinutes: number | null;
    ticks: number;
  };
};

function onTimeLine(late: number | null): { text: string; good: boolean } | null {
  if (late === null) return null; // no roster to measure against
  if (late <= 0) return { text: "On time", good: true };
  return { text: `In ${late} min after the start`, good: false };
}

export default function ShiftDonePage() {
  const { data, error, mutate } = useFetch<Today>("/api/hr/today");
  const now = new Date();

  if (error) {
    return (
      <div className="px-4 py-4">
        <PageHeader title="Shift done" backHref="/home" />
        <FetchError error={error} onRetry={() => mutate()} what="your shift" />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="px-4 py-4">
        <PageHeader title="Shift done" backHref="/home" />
        <div className="mt-4 h-40 animate-pulse rounded-card border border-line bg-surface" aria-hidden />
      </div>
    );
  }

  const first = data.name?.split(" ")[0] || "there";
  const m = momentOf({ now, clockedInAt: data.clockedInAt, shifts: data.shifts, lastOut: data.lastOut });
  const d = data.done;
  const onTime = d ? onTimeLine(d.lateMinutes) : null;
  const next = m.moment === "before" ? m.shift : m.next;

  return (
    <div className="px-4 py-4">
      <PageHeader title="Shift done" backHref="/home" />

      <div className="mt-2 rounded-card border border-line bg-surface px-5 py-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-ok-text" />
        <h1 className="mt-3 font-heading text-[22px] font-semibold text-text">Shift done, {first}</h1>
        <p className="mt-1 text-sm text-text-2">Thank you. Get home safe.</p>
        {d && (
          <p className="mt-3 text-[13px] text-text-2 tabular-nums">
            {clock12At(d.clockIn)} – {clock12At(d.clockOut)}
            {d.outletName ? ` · ${d.outletName}` : ""}
          </p>
        )}
      </div>

      {d && (
        <div className="mt-4">
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">What counted</p>
          <div className="divide-y divide-line rounded-card border border-line bg-surface">
            {onTime && (
              <div className="flex items-center gap-3 px-4 py-3">
                <Clock className={"h-5 w-5 shrink-0 " + (onTime.good ? "text-ok-text" : "text-warn-text")} />
                <p className="text-sm text-text">{onTime.text}</p>
              </div>
            )}
            <div className="flex items-center gap-3 px-4 py-3">
              <ClipboardCheck className="h-5 w-5 shrink-0 text-text-2" />
              <p className="text-sm text-text">
                {d.ticks === 0
                  ? "No checklist steps ticked by you"
                  : `${d.ticks} checklist ${d.ticks === 1 ? "step" : "steps"} ticked by you`}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="mt-4">
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-text-3">Next shift</p>
        <Link href="/hr/shifts" className="flex items-center gap-3 rounded-card border border-line bg-surface px-4 py-3">
          <CalendarDays className="h-5 w-5 shrink-0 text-text-2" />
          <p className="text-sm text-text tabular-nums">
            {next
              ? `${dayLabel(next.date, now)}, ${shiftRange(next)}${next.outletName ? ` · ${next.outletName}` : ""}`
              : "Not on the roster yet"}
          </p>
        </Link>
      </div>

      <Link href="/home" className="mt-6 block rounded-lg bg-ink py-3 text-center text-sm font-semibold text-on-ink">
        Back to Today
      </Link>
    </div>
  );
}
