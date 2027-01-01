"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Download, Loader2 } from "lucide-react";
import { formatRM } from "@celsius/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useFetch } from "@/lib/use-fetch";

type Row = { billId: string; supplier: string; number: string; outlet: string; dueDate: string | null; amount: number };
type Ready = Row & { key: string; bank: string; accountEnd: string; accountName: string; reference: string };
type Held = Row & { reason: string; onHold: boolean };
type Company = { company: string | null; bankFeedTo: string | null; balance: number | null; onTheWay: number; problem: string | null; ready: Ready[]; later: number; held: Held[] };
type FileBill = { billId: string; supplier: string; number: string; amount: number; state: "paid" | "waiting" | "unpaid" | "missing" | "returned" | "unclear"; date: string | null };
type PaymentFile = { id: string; company: string; payDate: string; reference: string; total: number; bills: FileBill[]; createdAt: string; cancelledAt: string | null };
type Data = { payDate: string; companies: Company[]; files: PaymentFile[] };

const dayText = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "No due date");
const shortCompany = (c: string) => c.replace(/\s*SDN\.?\s*BHD\.?\s*$/i, "");

const sum = (rows: { amount: number }[]) => rows.reduce((n, r) => n + Math.round(r.amount * 100), 0) / 100;
const needsLook = (b: FileBill) => b.state === "missing" || b.state === "returned" || b.state === "unclear";
const stateText = (b: FileBill) => ({
  paid: "Paid, in the bank feed",
  waiting: "Waiting for the bank feed",
  unpaid: "Not paid by this file",
  missing: `Not in the bank feed up to ${dayText(b.date)}. Check Maybank`,
  returned: `The money came back on ${dayText(b.date)}`,
  unclear: "More than one transfer or bill fits. Check the bank feed",
})[b.state];

type Ask = { kind: "make"; company: Company; chosen: Ready[] } | { kind: "failed"; file: PaymentFile; bill: FileBill } | { kind: "cancel"; file: PaymentFile } | { kind: "hold"; bill: Ready };

export default function SupplierPaymentsPage() {
  const [payDate, setPayDate] = useState("");
  const { data, error, isLoading, mutate } = useFetch<Data>(`/api/inventory/supplier-payments${payDate ? `?payDate=${payDate}` : ""}`, { dedupingInterval: 0 });
  const [ask, setAsk] = useState<Ask | null>(null);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function send(url: string, method: string, body?: object): Promise<{ id?: string } | null> {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) setProblem(json.error ?? "That did not work. Try again.");
      return res.ok ? json : null;
    } catch {
      setProblem("No connection. Nothing was changed on this screen; check the list before you try again.");
      return null;
    } finally {
      setBusy(false);
      setAsk(null);
      setReason("");
      void mutate();
    }
  }

  const isTicked = (b: Ready) => !unticked.has(b.billId);
  function tick(bills: Ready[], on: boolean) {
    setUnticked((old) => {
      const next = new Set(old);
      for (const b of bills) if (on) next.delete(b.billId); else next.add(b.billId);
      return next;
    });
  }

  async function makeFile(c: Company, chosen: Ready[]) {
    const file = await send("/api/inventory/supplier-payments", "POST", { company: c.company, payDate: data!.payDate, keys: chosen.map((b) => b.key) });
    if (file?.id) window.location.assign(`/api/inventory/supplier-payments/${file.id}`);
  }

  return (
    <div className="space-y-5 px-4 pt-6 pb-10 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold leading-[30px] tracking-[-0.01em] text-text">Pay suppliers</h1>
          <p className="mt-0.5 max-w-2xl text-sm text-text-2">
            One Maybank2u Biz file for each company, with every unpaid bill due on or before the payment date. Untick a bill to leave it out. No money moves until the file is uploaded and approved at Maybank.
          </p>
        </div>
        <label className="flex flex-col text-xs font-medium text-text-2">
          Payment date
          <Input type="date" className="mt-1 w-40" value={payDate || data?.payDate || ""} onChange={(e) => setPayDate(e.target.value)} />
        </label>
      </div>

      {problem && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-text">{problem}</p>}
      {error && <p role="alert" className="rounded-lg bg-danger-soft p-3 text-sm text-danger-text">The list could not be loaded. Check the payment date, then reload the page.</p>}
      {isLoading && <Loader2 className="h-5 w-5 animate-spin text-text-3" />}

      {data && data.files.some((f) => !f.cancelledAt && f.bills.some(needsLook)) && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-warn-soft p-3 text-sm text-warn-text">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Some payments were sent to the bank but are missing, came back or are unclear. See Files made, below.
        </p>
      )}

      {data?.companies.map((c) => {
        const chosen = c.ready.filter(isTicked);
        const left = c.balance === null ? null : c.balance - c.onTheWay;
        return (
        <section key={c.company ?? "none"} className="rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
            <div>
              <h2 className="text-base font-semibold text-text">{c.company ? shortCompany(c.company) : "Outlets with no company set"}</h2>
              <p className="text-xs text-text-3">
                {chosen.length} of {c.ready.length} ticked, {formatRM(sum(chosen))}
                {c.bankFeedTo && c.balance !== null && ` · Bank balance ${formatRM(c.balance)} on ${dayText(c.bankFeedTo)}`}
                {c.onTheWay > 0 && `, with ${formatRM(c.onTheWay)} already in files`}
                {c.later > 0 && ` · ${c.later} more for the next file (bank limit)`}
              </p>
            </div>
            {c.company && (
              <Button onClick={() => setAsk({ kind: "make", company: c, chosen })} disabled={busy || !!c.problem || chosen.length === 0} className="bg-ink text-on-ink hover:bg-ink-hover disabled:opacity-50">
                <Download className="mr-1.5 h-4 w-4" />
                Make bank file
              </Button>
            )}
          </div>
          {c.problem && (
            <p className="flex items-start gap-2 border-b border-line bg-warn-soft p-3 text-sm text-warn-text">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {c.problem}
            </p>
          )}
          {left !== null && chosen.length > 0 && sum(chosen) > left && (
            <p role="status" className="flex items-start gap-2 border-b border-line bg-warn-soft p-3 text-sm text-warn-text">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              The ticked bills are {formatRM(sum(chosen) - left)} more than the last bank balance can cover. Untick some and pay them in a later file, or check the balance at Maybank first.
            </p>
          )}
          {c.ready.length === 0 && c.held.length === 0 && <p className="p-4 text-sm text-text-3">Nothing is due by this date.</p>}
          {c.company && c.ready.length > 1 && (
            <label className="flex cursor-pointer items-center gap-3 border-b border-line px-4 py-2 text-xs font-medium text-text-2">
              <input
                type="checkbox" className="h-4 w-4 accent-ink" disabled={busy} checked={chosen.length === c.ready.length}
                ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && chosen.length < c.ready.length; }}
                onChange={() => tick(c.ready, chosen.length < c.ready.length)}
              />
              All bills
            </label>
          )}
          {c.ready.map((b) => (
            <div key={b.billId} className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-ink" disabled={busy} checked={isTicked(b)} onChange={(e) => tick([b], e.target.checked)} />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-text">{b.supplier} · {b.number}</span>
                  <span className="block text-xs text-text-3">{b.outlet} · due {dayText(b.dueDate)}</span>
                  <span className="block text-xs text-text-3">{b.accountName}, {b.bank} ending {b.accountEnd} · reference {b.reference}</span>
                </span>
              </label>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-sm font-medium tabular-nums text-text">{formatRM(b.amount)}</span>
                <button type="button" className="text-xs font-medium text-info-text" disabled={busy} onClick={() => setAsk({ kind: "hold", bill: b })}>Hold</button>
              </div>
            </div>
          ))}
          {c.held.length > 0 && (
            <details className="border-t border-line">
              <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-text-2">{c.held.length} not in the file, with the reason</summary>
              {c.held.map((b) => (
                <div key={b.billId} className="flex items-start justify-between gap-3 border-t border-line px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm text-text">{b.supplier} · {b.number}</p>
                    <p className="text-xs text-text-3">{b.outlet} · {b.dueDate ? `due ${dayText(b.dueDate)}` : "no due date"}</p>
                    <p className="text-xs text-warn-text">{b.reason}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm tabular-nums text-text-2">{formatRM(b.amount)}</span>
                    {b.onHold
                      ? <button type="button" className="text-xs font-medium text-info-text" disabled={busy} onClick={() => send("/api/inventory/supplier-payments/hold", "POST", { billId: b.billId, reason: "" })}>Stop holding</button>
                      : <Link href={`/inventory/invoices?search=${encodeURIComponent(b.number)}`} className="text-xs font-medium text-info-text">Open bill</Link>}
                  </div>
                </div>
              ))}
            </details>
          )}
        </section>
        );
      })}

      {data && data.files.length > 0 && (
        <section className="rounded-lg border border-line bg-surface">
          <h2 className="border-b border-line p-4 text-base font-semibold text-text">Files made</h2>
          {data.files.map((f) => (
            <div key={f.id} className="border-b border-line last:border-b-0">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-text">{shortCompany(f.company)} · {f.reference}</p>
                <p className="text-xs text-text-3">
                  Pay on {dayText(f.payDate)} · {f.bills.length} payments, {formatRM(f.total)} · {f.cancelledAt ? "Cancelled" : `${f.bills.filter((b) => b.state === "paid").length} of ${f.bills.length} paid`}
                </p>
              </div>
              {!f.cancelledAt && (
                <div className="flex gap-3 text-xs font-medium text-info-text">
                  <a href={`/api/inventory/supplier-payments/${f.id}`}>Download</a>
                  {!f.bills.some((b) => b.state === "paid" || b.state === "unclear") && <button type="button" disabled={busy} onClick={() => setAsk({ kind: "cancel", file: f })}>Cancel file</button>}
                </div>
              )}
            </div>
            {!f.cancelledAt && (
              <details open={f.bills.some(needsLook)}>
                <summary className="cursor-pointer px-4 pb-3 text-xs font-medium text-text-2">Bills in this file</summary>
                {f.bills.map((b) => (
                  <div key={b.billId} className="flex items-start justify-between gap-3 border-t border-line px-4 py-2">
                    <div className="min-w-0">
                      <p className="text-sm text-text">{b.supplier} · {b.number}</p>
                      <p className={`text-xs ${needsLook(b) ? "text-warn-text" : "text-text-3"}`}>{stateText(b)}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm tabular-nums text-text-2">{formatRM(b.amount)}</span>
                      {(b.state === "waiting" || b.state === "missing" || b.state === "returned") && (
                        <button type="button" className="text-xs font-medium text-info-text" disabled={busy} onClick={() => setAsk({ kind: "failed", file: f, bill: b })}>Not paid</button>
                      )}
                    </div>
                  </div>
                ))}
              </details>
            )}
            </div>
          ))}
        </section>
      )}

      <Dialog open={!!ask} onOpenChange={(open) => { if (!open && !busy) { setAsk(null); setReason(""); } }}>
        <DialogContent>
          {ask?.kind === "make" && (
            <>
              <DialogHeader><DialogTitle>Make the bank file?</DialogTitle></DialogHeader>
              <p className="text-sm text-text-2">
                {ask.chosen.length} {ask.chosen.length === 1 ? "payment" : "payments"}, {formatRM(sum(ask.chosen))}, from {shortCompany(ask.company.company!)} on {dayText(data!.payDate)}. These bills change to payment started, so they can&apos;t go into another file.
              </p>
              <p className="text-sm text-text-2">Upload the file to Maybank2u Biz as it is. Don&apos;t open and save it in Excel: Excel changes long account numbers.</p>
              <Button onClick={() => makeFile(ask.company, ask.chosen)} disabled={busy} className="bg-ink text-on-ink hover:bg-ink-hover">{busy ? "Making the file" : "Make and download"}</Button>
            </>
          )}
          {ask?.kind === "cancel" && (
            <>
              <DialogHeader><DialogTitle>Cancel {ask.file.reference}?</DialogTitle></DialogHeader>
              <p className="text-sm text-text-2">Only if it was not uploaded, or Maybank rejected all of it. Its bills go back to unpaid and come up in the next file, so cancelling an uploaded file could pay them twice.</p>
              <Button onClick={() => send(`/api/inventory/supplier-payments/${ask.file.id}`, "DELETE")} disabled={busy} className="bg-ink text-on-ink hover:bg-ink-hover">It was not paid, cancel it</Button>
            </>
          )}
          {ask?.kind === "failed" && (
            <>
              <DialogHeader><DialogTitle>Was this bill not paid?</DialogTitle></DialogHeader>
              <p className="text-sm text-text-2">
                {ask.bill.supplier} {ask.bill.number}, {formatRM(ask.bill.amount)}. {ask.bill.state === "returned"
                  ? "The bank feed shows the money came back."
                  : "Only if it was left unticked at Maybank, or Maybank shows it as rejected or failed. If it is still being processed, the supplier could be paid twice."} The bill goes back to unpaid and comes up in the next file.
              </p>
              <Button onClick={() => send(`/api/inventory/supplier-payments/${ask.file.id}/failed`, "POST", { billId: ask.bill.billId })} disabled={busy} className="bg-ink text-on-ink hover:bg-ink-hover">Put it back to unpaid</Button>
            </>
          )}
          {ask?.kind === "hold" && (
            <>
              <DialogHeader><DialogTitle>Hold {ask.bill.supplier} {ask.bill.number}?</DialogTitle></DialogHeader>
              <label className="text-sm text-text-2">
                Why should this bill wait?
                <Input className="mt-1" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. 2 cartons short, waiting for a credit note" />
              </label>
              <Button onClick={() => send("/api/inventory/supplier-payments/hold", "POST", { billId: ask.bill.billId, reason })} disabled={busy || !reason.trim()} className="bg-ink text-on-ink hover:bg-ink-hover">Hold this bill</Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
