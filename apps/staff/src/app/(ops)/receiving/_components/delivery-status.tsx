"use client";

// After the photo is saved: the system reads it and finds the order. If there is
// one, staff count what arrived; if not, they're done.

import { useCallback, useEffect, useState } from "react";
import { Camera, Check, Clock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type CountItem = { id: string; product: string; sku: string; uom: string };
type State =
  | { state: "reading" }
  | { state: "unread" }
  | { state: "office"; supplier: string | null }
  | { state: "count"; supplier: string | null; orderNumber: string; items: CountItem[] }
  | { state: "done"; supplier: string | null; items: number; openLines: number };

const POLL_MS = 2_000;
/** Reading takes 10 to 20 seconds; after this the person shouldn't wait for it. */
const WAIT_MS = 45_000;

const isPerishable = (name: string) => /milk|cream|yogurt/i.test(name);
const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;

export function DeliveryStatus({ id, onClose, onRetake }: { id: string; onClose: () => void; onRetake: () => void }) {
  const [state, setState] = useState<State>({ state: "reading" });
  const [slow, setSlow] = useState(false);
  const [counted, setCounted] = useState(false);

  useEffect(() => {
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const check = async () => {
      const next: State | null = await fetch(`/api/receivings/${id}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (stopped) return;
      if (next && next.state !== "reading") return setState(next);
      if (Date.now() - started > WAIT_MS) return setSlow(true);
      timer = setTimeout(check, POLL_MS);
    };
    check();
    return () => { stopped = true; clearTimeout(timer); };
  }, [id]);

  if (counted) return <Message done title="Count saved" text="The office checks any difference." onClose={onClose} />;
  if (state.state === "reading") {
    return slow
      ? <Message title="Photo saved" text="Reading is taking longer than usual. You can leave; if it needs a count, it shows under Recently received." onClose={onClose} />
      : <Message busy title="Photo saved" text="Reading the paper and looking for the order. You can leave, the system finishes it." onClose={onClose} />;
  }
  if (state.state === "unread") {
    return (
      <div className="flex flex-col items-center gap-3 px-4 py-16" role="status">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-sunken"><Camera className="h-7 w-7 text-text-2" /></div>
        <p className="text-base font-semibold text-text">Couldn&apos;t read the photo</p>
        <p className="max-w-xs text-center text-sm text-text-2">Take it again with the whole DO or invoice flat and in the frame.</p>
        <Button className="mt-3 h-12 w-full max-w-xs text-base" onClick={onRetake}>Take it again</Button>
        <Button variant="outline" className="h-12 w-full max-w-xs text-base" onClick={onClose}>Leave it with the office</Button>
      </div>
    );
  }
  if (state.state === "office") return <Message done title="Delivery saved" text="The office checks this one. Nothing more for you to do." onClose={onClose} />;
  if (state.state === "done") {
    return (
      <Message
        done
        title="Delivery saved"
        text={[state.items > 0 ? `${items(state.items)}${state.supplier ? ` from ${state.supplier}` : ""} added to stock.` : null, state.openLines > 0 ? `The office checks ${state.openLines} more.` : null].filter(Boolean).join(" ") || "Nothing more for you to do."}
        onClose={onClose}
      />
    );
  }
  return <CountForm id={id} delivery={state} onSaved={() => setCounted(true)} onClose={onClose} />;
}

function Message({ title, text, busy, done, onClose }: { title: string; text: string; busy?: boolean; done?: boolean; onClose: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-16" role="status">
      <div className={`flex h-14 w-14 items-center justify-center rounded-full ${done ? "bg-ok-soft" : "bg-sunken"}`}>
        {busy ? <Loader2 className="h-7 w-7 animate-spin text-text-2" /> : done ? <Check className="h-7 w-7 text-ok-text" /> : <Clock className="h-7 w-7 text-text-2" />}
      </div>
      <p className="text-base font-semibold text-text">{title}</p>
      <p className="max-w-xs text-center text-sm text-text-2">{text}</p>
      <Button variant={busy ? "outline" : "default"} className="mt-3 h-12 w-full max-w-xs text-base" onClick={onClose}>{busy ? "Leave" : "Done"}</Button>
    </div>
  );
}

function CountForm({ id, delivery, onSaved, onClose }: { id: string; delivery: Extract<State, { state: "count" }>; onSaved: () => void; onClose: () => void }) {
  // Counts start blank and no amount is shown, so the count is what is on the
  // floor and not a copy of the paper.
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [expiry, setExpiry] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = delivery.items.filter((i) => !(parseFloat(counts[i.id] ?? "") >= 0)).length;

  const save = useCallback(async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/receivings/${id}/count`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: delivery.items.map((i) => ({ id: i.id, quantity: parseFloat(counts[i.id]), expiryDate: expiry[i.id] || null })) }),
      });
      if (res.ok) return onSaved();
      setError((await res.json().catch(() => null))?.error ?? "Couldn't save the count. Try again.");
    } catch {
      setError("No connection. The count isn't saved yet, try again.");
    } finally {
      setSaving(false);
    }
  }, [id, delivery.items, counts, expiry, onSaved]);

  return (
    <div className="px-4 py-3">
      <div className="mx-auto max-w-lg space-y-3">
        <div className="flex items-start justify-between gap-3 rounded-lg bg-ok-soft px-3 py-2.5">
          <div>
            <p className="text-sm font-medium text-ok-text">Order found</p>
            <p className="text-sm text-text">{[delivery.supplier, delivery.orderNumber].filter(Boolean).join(" · ")}</p>
          </div>
          <button onClick={onClose} className="-my-1 min-h-11 shrink-0 px-2 text-sm text-text-2">Later</button>
        </div>
        <div>
          <h2 className="text-sm font-medium text-text">Count what arrived</h2>
          <p className="text-xs text-text-2">Type 0 if an item didn&apos;t come. The office checks any difference.</p>
        </div>
        <div className="space-y-2">
          {delivery.items.map((item) => (
            <Card key={item.id} className={`py-0 ${(counts[item.id] ?? "") !== "" ? "border-ok/30" : ""}`}>
              <div className="px-3 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text">{item.product}</p>
                    <p className="text-xs text-text-3">{item.sku}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      aria-label={`Count of ${item.product}`}
                      value={counts[item.id] ?? ""}
                      onChange={(e) => setCounts((p) => ({ ...p, [item.id]: e.target.value }))}
                      className="h-11 w-20 text-center"
                    />
                    <span className="max-w-24 text-xs text-text-2">{item.uom}</span>
                  </div>
                </div>
                {isPerishable(item.product) && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-text-3">
                    Expiry:
                    <Input type="date" value={expiry[item.id] ?? ""} onChange={(e) => setExpiry((p) => ({ ...p, [item.id]: e.target.value }))} className="h-11 w-40 text-xs" />
                  </label>
                )}
              </div>
            </Card>
          ))}
        </div>
        <div className="pb-16">
          {error && <p role="alert" className="mb-2 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-text">{error}</p>}
          <Button className="h-12 w-full bg-ink text-base hover:bg-ink-hover" disabled={left > 0 || saving} onClick={save}>
            {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
            {saving ? "Saving..." : left > 0 ? `${items(left)} left to count` : "Save count"}
          </Button>
        </div>
      </div>
    </div>
  );
}
