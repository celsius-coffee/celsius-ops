"use client";

import { useState } from "react";
import type { ShiftOutlet, ShiftPerson, ShiftState } from "@/lib/today/shifts";
import { Chips, MoreLink, Panel } from "@/components/numbers/kit";
import { shortOutlet } from "@/lib/sales/math";

const WORD: Record<ShiftState, string> = { working: "Working", late: "Came late", missing: "Not in yet", later: "Later", done: "Finished", absent: "Did not come" };
const RING: Record<ShiftState, string> = { working: "var(--ok)", late: "var(--warn)", missing: "var(--danger)", later: "var(--line-2)", done: "var(--other)", absent: "var(--danger)" };
const at = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-US", { timeZone: "Asia/Kuala_Lumpur", hour: "numeric", minute: "2-digit" }) : "");
const firstName = (n: string) => n.trim().split(/\s+/)[0];
const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
const CREWS = ["Supervisor", "Barista", "Kitchen", "Part-timer", "Other"] as const;

function Face({ p, on, pick }: { p: ShiftPerson; on: boolean; pick: () => void }) {
  const bad = p.state === "missing" || p.state === "absent";
  return (
    <button type="button" onClick={pick} aria-pressed={on} title={`${p.name}: ${WORD[p.state]}`} className={"flex w-[74px] flex-col items-center gap-1 rounded-ctl px-1 py-2 " + (on ? "bg-sel" : "hover:bg-raised")}>
      <span className="grid size-12 place-items-center rounded-full" style={{ background: `conic-gradient(${RING[p.state]} ${bad ? 100 : p.done}%, var(--line) 0)`, opacity: p.state === "done" ? 0.6 : 1 }}>
        {p.photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed link that changes each time
          <img src={p.photo} alt="" className="size-[42px] rounded-full border-2 border-surface object-cover" />
        ) : (
          <span className="grid size-[42px] place-items-center rounded-full border-2 border-surface bg-sunken text-[13px] font-semibold text-text-2">{initials(p.name)}</span>
        )}
      </span>
      <span className="w-full truncate text-center text-[12px] font-medium text-text">{firstName(p.name)}</span>
      <span className={"text-center text-[11px] leading-3 " + (bad ? "text-danger-text" : p.state === "late" ? "text-warn-text" : "text-text-3")}>{WORD[p.state]}</span>
    </button>
  );
}

const plural = (n: number, word: string) => (n ? `${n} ${word}` : "");
const list = (xs: (string | false)[]) => xs.filter(Boolean).join(" · ");

/** Shifts today, grouped by outlet (owner, 30 Dec 2026: "shifts today by outlet"). */
export function Shifts({ outlets, day = "today" }: { outlets: ShiftOutlet[]; day?: "today" | "yesterday" }) {
  const [crew, setCrew] = useState<string>("all");
  const [open, setOpen] = useState<string | null>(null);
  const all = outlets.flatMap((o) => o.people);
  const past = day === "yesterday";
  const n = (ps: ShiftPerson[], ...s: ShiftState[]) => ps.filter((p) => s.includes(p.state)).length;
  const crews = CREWS.filter((c) => all.some((p) => p.crew === c));
  return (
    <Panel title={`Shifts ${day}`} sub={list([`${all.length} staff`, plural(n(all, "working", "late"), "working"), plural(n(all, "missing"), "not in yet"), plural(n(all, "absent"), "did not come"), plural(n(all, "done"), "finished"), plural(n(all, "later"), "later")])}
      foot={<MoreLink href="/hr/roster">Open roster</MoreLink>}>
      {crews.length > 1 && <Chips label="Team" value={crew} onPick={setCrew} options={[{ key: "all", label: `All ${all.length}` }, ...crews.map((c) => ({ key: c as string, label: `${c} ${all.filter((p) => p.crew === c).length}` }))]} />}
      <div className="mt-3 flex flex-col divide-y divide-line">
        {outlets.map((o) => {
          const shown = o.people.filter((p) => crew === "all" || p.crew === crew);
          const who = shown.find((p) => p.userId === open);
          return (
            <div key={o.outletId} className="py-3 first:pt-0 last:pb-0">
              <p className="text-[13px]"><b className="font-semibold text-text">{shortOutlet(o.name)}</b> <span className="text-text-3">{list([past ? "" : `${n(shown, "working", "late")} working`, past && plural(n(shown, "absent"), "did not come"), plural(n(shown, "missing"), "not in yet"), plural(n(shown, "done"), "finished"), plural(n(shown, "later"), "later")])}</span></p>
              {shown.length > 0 ? <div className="-mx-1 mt-1 flex flex-wrap">{shown.map((p) => <Face key={p.userId} p={p} on={p.userId === open} pick={() => setOpen(open === p.userId ? null : p.userId)} />)}</div> : <p className="mt-1 text-[13px] text-text-3">Nobody in this team here {day}.</p>}
              {who && (
                <p className="mt-1 rounded-ctl bg-sunken px-3 py-2 text-[13px] text-text-2">
                  <b className="font-semibold text-text">{who.name}</b>{who.crew !== "Other" ? `, ${who.crew.toLowerCase()}` : ""}. {who.start ? `Shift ${at(who.start)}${who.end ? ` to ${at(who.end)}` : ""}.` : "No shift on the roster."}{" "}
                  {who.clockIn ? `Clocked in ${at(who.clockIn)}${who.state === "late" || (who.state === "done" && who.lateMinutes > 5) ? `, ${who.lateMinutes} minutes late` : ""}.` : who.state === "later" ? "Not started yet." : "No clock-in."}{who.clockOut ? ` Clocked out ${at(who.clockOut)}.` : ""}
                </p>
              )}
              {(o.resting.length > 0 || o.leave.length > 0) && <p className="mt-1 text-[12px] text-text-3">{list([o.resting.length > 0 && `Resting: ${o.resting.map(firstName).join(", ")}`, o.leave.length > 0 && `On leave: ${o.leave.map(firstName).join(", ")}`])}</p>}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
