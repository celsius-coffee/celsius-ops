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
type Ready = Row & { bank: string; accountEnd: string; accountName: string; reference: string };
type Held = Row & { reason: string; onHold: boolean };
type Company = { company: string | null; bankFeedTo: string | null; problem: string | null; total: number; key: string; ready: Ready[]; later: number; held: Held[] };
type PaymentFile = { id: string; company: string; payDate: string; reference: string; total: number; count: number; paid: number; createdAt: string; cancelledAt: string | null };
type Data = { payDate: string; companies: Company[]; files: PaymentFile[] };

const dayText = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "No due date");
const shortCompany = (c: string) => c.replace(/\s*SDN\.?\s*BHD\.?\s*$/i, "");

type Ask = { kind: "make"; company: Company } | { kind: "cancel"; file: PaymentFile } | { kind: "hold"; bill: Ready };

export default function SupplierPaymentsPage() {
  const [payDate, setPayDate] = useState("");
  const { data, error, isLoading, mutate } = useFetch<Data>(`/api/inventory/supplier-payments${payDate ? `?payDate=${payDate}` : ""}`, { dedupingInterval: 0 });
  const [ask, setAsk] = useState<Ask | null>(null);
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

  async function makeFile(c: Company) {
    const file = await send("/api/inventory/supplier-payments", "POST", { company: c.company, payDate: data!.payDate, key: c.key });
    if (file?.id) window.location.assign(`/api/inventory/supplier-payments/${file.id}`);
  }

  return (
    <div className="space-y-5 px-4 pt-6 pb-10 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold leading-[30px] tracking-[-0.01em] text-text">Pay suppliers</h1>
          <p className="mt-0.5 max-w-2xl text-sm text-text-2">
            One Maybank2u Biz file for each company, with every bill due by the payment date that the bank feed shows as unpaid. No money moves until the file is uploaded and approved at Maybank.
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

      {data?.companies.map((c) => (
        <section key={c.company ?? "none"} className="rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
            <div>
              <h2 className="text-base font-semibold text-text">{c.company ? shortCompany(c.company) : "Outlets with no company set"}</h2>
              <p className="text-xs text-text-3">
                {c.ready.length} to pay, {formatRM(c.total)}
                {c.bankFeedTo && ` · Bank feed up to ${dayText(c.bankFeedTo)}`}
                {c.later > 0 && ` · ${c.later} more for the next file (bank limit)`}
              </p>
            </div>
            {c.company && (
              <Button onClick={() => setAsk({ kind: "make", company: c })} disabled={busy || !!c.problem || c.ready.length === 0} className="bg-ink text-on-ink hover:bg-ink-hover disabled:opacity-50">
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
          {c.ready.length === 0 && c.held.length === 0 && <p className="p-4 text-sm text-text-3">Nothing is due by this date.</p>}
          {c.ready.map((b) => (
            <div key={b.billId} className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0">
              <div className="min-w-0">
                <p className="text-sm font-medium text-text">{b.supplier} · {b.number}</p>
                <p className="text-xs text-text-3">{b.outlet} · due {dayText(b.dueDate)}</p>
                <p className="text-xs text-text-3">{b.accountName}, {b.bank} ending {b.accountEnd} · reference {b.reference}</p>
              </div>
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
      ))}

      {data && data.files.length > 0 && (
        <section className="rounded-lg border border-line bg-surface">
          <h2 className="border-b border-line p-4 text-base font-semibold text-text">Files made</h2>
          {data.files.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 last:border-b-0">
              <div>
                <p className="text-sm font-medium text-text">{shortCompany(f.company)} · {f.reference}</p>
                <p className="text-xs text-text-3">
                  Pay on {dayText(f.payDate)} · {f.count} payments, {formatRM(f.total)} · {f.cancelledAt ? "Cancelled" : `${f.paid} of ${f.count} paid`}
                </p>
              </div>
              {!f.cancelledAt && (
                <div className="flex gap-3 text-xs font-medium text-info-text">
                  <a href={`/api/inventory/supplier-payments/${f.id}`}>Download</a>
                  {f.paid === 0 && <button type="button" disabled={busy} onClick={() => setAsk({ kind: "cancel", file: f })}>Cancel file</button>}
                </div>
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
                {ask.company.ready.length} payments, {formatRM(ask.company.total)}, from {shortCompany(ask.company.company!)} on {dayText(data!.payDate)}. These bills change to payment started, so they can&apos;t go into another file.
              </p>
              <p className="text-sm text-text-2">Upload the file to Maybank2u Biz as it is. Don&apos;t open and save it in Excel: Excel changes long account numbers.</p>
              <Button onClick={() => makeFile(ask.company)} disabled={busy} className="bg-ink text-on-ink hover:bg-ink-hover">{busy ? "Making the file" : "Make and download"}</Button>
            </>
          )}
          {ask?.kind === "cancel" && (
            <>
              <DialogHeader><DialogTitle>Cancel {ask.file.reference}?</DialogTitle></DialogHeader>
              <p className="text-sm text-text-2">Only if it was not uploaded, or Maybank rejected all of it. Its bills go back to unpaid and come up in the next file, so cancelling an uploaded file could pay them twice.</p>
              <Button onClick={() => send(`/api/inventory/supplier-payments/${ask.file.id}`, "DELETE")} disabled={busy} className="bg-ink text-on-ink hover:bg-ink-hover">It was not paid, cancel it</Button>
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
