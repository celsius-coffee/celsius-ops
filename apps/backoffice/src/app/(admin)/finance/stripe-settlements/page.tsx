"use client";

// Per-outlet Stripe settlement split. Pickup-app Stripe charges all land in
// Celsius Coffee Sdn. Bhd. (Shah Alam). Tamarind and Conezion are separate
// Sdn. Bhd. companies, so this page shows each outlet's Stripe net and records
// the HQ → outlet Maybank transfer once it has been paid.

import { useMemo, useState } from "react";
import { DateRangePicker } from "@/components/date-range-picker";
import { useFetch } from "@/lib/use-fetch";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from "@celsius/ui";
import {
  Building2,
  Check,
  Copy,
  Download,
  Loader2,
  RefreshCw,
} from "lucide-react";
import {
  formatMaybankAccount,
  ordersToCsv,
  resolvePeriodPreset,
  summariesToCsv,
  type OrderSettlementRow,
  type OutletSettlementSummary,
  type PeriodPreset,
} from "@/lib/finance/stripe-settlements";
import { mytYmd } from "@/lib/inventory/myt-date";

type HistoryRow = {
  id: string;
  storeId: string;
  periodStart: string;
  periodEnd: string;
  netAmountRm: number;
  status: string;
  paidAt: string | null;
  bankReference: string | null;
  paidToAccount: string | null;
  notes: string | null;
};

type Report = {
  from: string;
  to: string;
  orders: OrderSettlementRow[];
  outlets: OutletSettlementSummary[];
  unsyncedCount: number;
  lastSyncedAt: string | null;
  stripeConfigured: boolean;
  tablesReady: boolean;
  history: HistoryRow[];
};

const RM = (n: number | null | undefined) => {
  if (n == null) return "—";
  return new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR" }).format(n);
};

function downloadCsv(filename: string, csv: string) {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function copyText(value: string) {
  await navigator.clipboard.writeText(value);
}

export default function StripeSettlementsPage() {
  const initial = resolvePeriodPreset("thisMonth");
  const [preset, setPreset] = useState<PeriodPreset>("thisMonth");
  const [dateFrom, setDateFrom] = useState(initial.from);
  const [dateTo, setDateTo] = useState(initial.to);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [payFor, setPayFor] = useState<OutletSettlementSummary | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const qs = `from=${dateFrom}&to=${dateTo}`;
  const { data, error, isLoading, mutate } = useFetch<Report>(`/api/finance/stripe-settlements?${qs}`);

  function applyPreset(next: PeriodPreset) {
    setPreset(next);
    if (next === "custom") return;
    const range = resolvePeriodPreset(next);
    setDateFrom(range.from);
    setDateTo(range.to);
  }

  async function onCopy(label: string, value: string) {
    await copyText(value);
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  }

  async function syncFees() {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const res = await fetch("/api/finance/stripe-settlements/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: dateFrom, to: dateTo }),
      });
      const body = await res.json() as { error?: string; synced?: number; skipped?: number; failed?: number };
      if (!res.ok) {
        setSyncMsg(body.error ?? `Sync failed (${res.status})`);
      } else {
        setSyncMsg(`Synced ${body.synced ?? 0} orders (${body.skipped ?? 0} already cached, ${body.failed ?? 0} failed).`);
        await mutate();
      }
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : "Sync failed");
    } finally {
      setSyncing(false);
    }
  }

  function openPay(outlet: OutletSettlementSummary) {
    setPayFor(outlet);
    setPayAmount(outlet.remainingRm.toFixed(2));
    setPayRef("");
    setPayNotes("");
    setPayDate(new Date().toISOString().slice(0, 10));
    setFormError(null);
  }

  async function recordPaid() {
    if (!payFor) return;
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch("/api/finance/stripe-settlements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId: payFor.storeId,
          periodStart: dateFrom,
          periodEnd: dateTo,
          netAmountRm: Number(payAmount),
          bankReference: payRef,
          paidToAccount: payFor.entity.maybankAccount,
          notes: payNotes,
          paidAt: `${payDate}T12:00:00+08:00`,
          orderCount: payFor.orderCount,
          grossAmountRm: payFor.grossRm,
          stripeFeesRm: payFor.stripeFeesRm ?? 0,
          refundsRm: payFor.refundsRm,
        }),
      });
      const body = await res.json() as { error?: string };
      if (!res.ok) {
        setFormError(body.error ?? "Could not record settlement");
        return;
      }
      setPayFor(null);
      await mutate();
    } finally {
      setSaving(false);
    }
  }

  async function voidSettlement(id: string) {
    const res = await fetch(`/api/finance/stripe-settlements/${id}/void`, { method: "POST" });
    if (res.ok) await mutate();
  }

  const feesBanner = data && data.unsyncedCount > 0;

  const lastSyncedLabel = useMemo(() => {
    if (!data?.lastSyncedAt) return "Never synced";
    return new Date(data.lastSyncedAt).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur" });
  }, [data?.lastSyncedAt]);

  return (
    <div className="space-y-4 px-4 pt-6 pb-10 md:px-8">
      <header className="min-w-0">
        <h1 className="text-2xl font-semibold leading-[30px] tracking-[-0.01em] text-text">Stripe settlements</h1>
        <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
          Pickup-app Stripe payouts land in Celsius Coffee Sdn. Bhd. (Shah Alam). Split each MYT period by outlet,
          sync exact Stripe fees, then record the Maybank transfer to Tamarind or Conezion.
        </p>
      </header>

      {data && !data.tablesReady && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Settlement tables are not in the live database yet. Apply the SQL migration before recording payments or syncing fees.
        </div>
      )}

      <div className="space-y-2 rounded-lg border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-muted-foreground">Period
            <select
              value={preset}
              onChange={(e) => applyPreset(e.target.value as PeriodPreset)}
              className="h-8 rounded-md border bg-background px-2 text-xs sm:text-sm"
            >
              <option value="thisMonth">This month</option>
              <option value="lastMonth">Last month</option>
              <option value="novDec2026">Nov–Dec 2026 / All Unsettled window</option>
              <option value="allUnsettled">All unsettled</option>
              <option value="custom">Custom range…</option>
            </select>
          </label>
          <DateRangePicker
            size="xs"
            start={dateFrom}
            end={dateTo}
            onChange={(s, e) => { setDateFrom(s); setDateTo(e); setPreset("custom"); }}
          />
          <Button variant="outline" size="sm" className="h-8" onClick={syncFees} disabled={syncing}>
            {syncing ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <RefreshCw className="mr-1 h-3 w-3" />}
            Sync Stripe Fees
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            disabled={!data}
            onClick={() => data && downloadCsv(`stripe-settlements-orders_${dateFrom}_${dateTo}.csv`, ordersToCsv(data.orders))}
          >
            <Download className="mr-1 h-3 w-3" /> CSV orders
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            disabled={!data}
            onClick={() => data && downloadCsv(`stripe-settlements-summary_${dateFrom}_${dateTo}.csv`, summariesToCsv(data.outlets, dateFrom, dateTo))}
          >
            <Download className="mr-1 h-3 w-3" /> CSV summary
          </Button>
        </div>
        <div className="flex flex-wrap gap-x-4 text-xs text-muted-foreground">
          <span>MYT {dateFrom} → {dateTo}</span>
          <span>Last synced: {lastSyncedLabel}</span>
          <span>{data ? `${data.unsyncedCount} unsynced order${data.unsyncedCount === 1 ? "" : "s"}` : ""}</span>
          {data && !data.stripeConfigured && <span>STRIPE_SECRET_KEY is not set on Office — fees cannot sync yet.</span>}
        </div>
        {syncMsg && <p className="text-xs text-muted-foreground">{syncMsg}</p>}
      </div>

      {feesBanner && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Fees not synced yet — click Sync Stripe Fees. Gross amounts below are exact; fee, refund, and net figures stay incomplete until the cache is filled.
        </div>
      )}

      {isLoading && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
      {error && <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">Failed to load: {String(error)}</div>}

      {data && (
        <div className="grid gap-3 lg:grid-cols-3">
          {data.outlets.map((o) => (
            <section key={o.storeId} className="rounded-lg border bg-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-semibold">{o.entity.displayName}</h2>
                  <p className="text-xs text-muted-foreground">{o.entity.legalName}</p>
                  <p className="text-xs text-muted-foreground">{o.entity.registrationNo}</p>
                </div>
                {o.entity.isHqPayoutAccount ? <Badge>HQ payout</Badge> : <Badge variant="outline">Intercompany</Badge>}
              </div>
              <div className="flex items-center gap-2 text-sm">
                <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="font-mono">{formatMaybankAccount(o.entity.maybankAccount)}</span>
                <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => onCopy(`${o.storeId}-acct`, o.entity.maybankAccount)} title="Copy account number">
                  {copied === `${o.storeId}-acct` ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">Orders</dt><dd className="text-right tabular-nums">{o.orderCount}</dd>
                <dt className="text-muted-foreground">Gross</dt><dd className="text-right tabular-nums">{RM(o.grossRm)}</dd>
                <dt className="text-muted-foreground">Stripe fees</dt>
                <dd className="text-right tabular-nums">{o.feesSynced ? RM(o.stripeFeesRm) : "Fees not synced yet"}</dd>
                {o.feesSynced && (
                  <>
                    <dt className="text-muted-foreground pl-2">FPX</dt><dd className="text-right tabular-nums">{RM(o.feeBreakdown.fpxFeeRm)}</dd>
                    <dt className="text-muted-foreground pl-2">Card / wallet</dt><dd className="text-right tabular-nums">{RM(o.feeBreakdown.cardWalletFeeRm)}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Refunds</dt><dd className="text-right tabular-nums">{RM(o.refundsRm)}</dd>
                <dt className="font-medium">Net owed</dt>
                <dd className="text-right font-medium tabular-nums flex items-center justify-end gap-1">
                  {RM(o.netOwedRm)}
                  <button type="button" className="text-muted-foreground hover:text-foreground" onClick={() => onCopy(`${o.storeId}-net`, o.netOwedRm.toFixed(2))} title="Copy net amount">
                    {copied === `${o.storeId}-net` ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </dd>
                <dt className="text-muted-foreground">Already paid</dt><dd className="text-right tabular-nums">{RM(o.alreadyPaidRm)}</dd>
                <dt className="font-medium">Remaining</dt><dd className="text-right font-semibold tabular-nums">{RM(o.remainingRm)}</dd>
              </dl>
              <p className="text-xs text-muted-foreground">{o.hqNote}</p>
              {!o.entity.isHqPayoutAccount && (
                <Button size="sm" className="w-full" onClick={() => openPay(o)} disabled={o.remainingRm <= 0}>
                  Record transfer paid
                </Button>
              )}
            </section>
          ))}
        </div>
      )}

      {data && (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Outlet</th>
                <th className="px-3 py-2">Legal entity</th>
                <th className="px-3 py-2">Maybank</th>
                <th className="px-3 py-2 text-right">Orders</th>
                <th className="px-3 py-2 text-right">Gross</th>
                <th className="px-3 py-2 text-right">Fees</th>
                <th className="px-3 py-2 text-right">Refunds</th>
                <th className="px-3 py-2 text-right">Net owed</th>
                <th className="px-3 py-2 text-right">Paid</th>
                <th className="px-3 py-2 text-right">Remaining</th>
              </tr>
            </thead>
            <tbody>
              {data.outlets.map((o) => (
                <tr key={o.storeId} className="border-t">
                  <td className="px-3 py-2">{o.entity.displayName}</td>
                  <td className="px-3 py-2">{o.entity.legalName}</td>
                  <td className="px-3 py-2 font-mono">{formatMaybankAccount(o.entity.maybankAccount)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{o.orderCount}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{RM(o.grossRm)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{o.feesSynced ? RM(o.stripeFeesRm) : "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{RM(o.refundsRm)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{RM(o.netOwedRm)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{RM(o.alreadyPaidRm)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium">{RM(o.remainingRm)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.history.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold">Paid settlement history</h2>
          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Outlet</th>
                  <th className="px-3 py-2">Period (MYT)</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2">Reference</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {data.history.map((h) => (
                  <tr key={h.id} className="border-t">
                    <td className="px-3 py-2">{h.storeId}</td>
                    <td className="px-3 py-2">{mytYmd(new Date(h.periodStart))} → {mytYmd(new Date(h.periodEnd))}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{RM(h.netAmountRm)}</td>
                    <td className="px-3 py-2">{h.bankReference ?? "—"}</td>
                    <td className="px-3 py-2">{h.status}{h.paidAt ? ` · ${mytYmd(new Date(h.paidAt))}` : ""}</td>
                    <td className="px-3 py-2 text-right">
                      {h.status !== "VOID" && (
                        <Button variant="outline" size="sm" className="h-7" onClick={() => voidSettlement(h.id)}>Void</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Dialog open={!!payFor} onOpenChange={(open) => { if (!open) setPayFor(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record transfer to {payFor?.entity.displayName}</DialogTitle>
            <DialogDescription>
              Celsius Coffee Sdn. Bhd. pays {payFor?.entity.legalName} for Stripe net collected at HQ.
            </DialogDescription>
          </DialogHeader>
          {payFor && (
            <div className="space-y-3 text-sm">
              <label className="block">Amount (RM)
                <Input className="mt-1" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
              </label>
              <label className="block">Recipient Maybank
                <Input className="mt-1 font-mono" value={formatMaybankAccount(payFor.entity.maybankAccount)} readOnly />
              </label>
              <label className="block">Paid date
                <Input className="mt-1" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
              </label>
              <label className="block">Bank transfer reference
                <Input className="mt-1" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="Maybank ref" />
              </label>
              <label className="block">Notes
                <Input className="mt-1" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
              </label>
              {formError && <p className="text-sm text-destructive">{formError}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayFor(null)}>Cancel</Button>
            <Button onClick={recordPaid} disabled={saving}>{saving ? "Saving…" : "Mark paid"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
