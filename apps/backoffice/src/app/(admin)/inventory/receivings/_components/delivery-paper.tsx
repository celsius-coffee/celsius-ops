"use client";

// A delivery staff photographed: the photos, what the system read, the lines it
// wasn't sure of, and the order and bill it may belong to.

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { formatRM } from "@celsius/shared";
import type { PaperRead } from "@celsius/db";
import { toast } from "@celsius/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFetch } from "@/lib/use-fetch";

type Paper = {
  photos: string[];
  read: PaperRead | null;
  supplierId: string | null;
  order: { id: string; number: string; date: string; items: string[] } | null;
  bill: { id: string; number: string; ref: string | null; amount: number; issueDate: string; outlet: string } | null;
};
type Product = { id: string; name: string; sku: string; baseUom: string; isActive: boolean; packages: { id: string; name: string; label: string }[] };
type Choice = { productId: string; packageId: string; quantity: string; skip: boolean };

const LOOSE = "loose";

export function DeliveryPaper({ id, onSaved }: { id: string; onSaved: () => void }) {
  const url = `/api/inventory/receivings/${id}/paper`;
  const { data, isLoading, mutate } = useFetch<Paper>(url);
  const read = data?.read ?? null;
  const open = read?.status === "read" && !read.alreadyIn ? read.lines.flatMap((l, index) => (l.state === "open" ? [{ ...l, index }] : [])) : [];
  const needsSupplier = !!read && read.status === "read" && !data?.supplierId;
  const { data: products = [] } = useFetch<Product[]>(open.length ? "/api/inventory/products" : null);
  const { data: suppliers = [] } = useFetch<{ id: string; name: string; status: string }[]>(needsSupplier ? "/api/inventory/suppliers?names=1" : null);

  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [supplierId, setSupplierId] = useState("");
  const [busy, setBusy] = useState(false);

  const choiceOf = (l: (typeof open)[number]): Choice =>
    choices[l.index] ?? {
      productId: l.productId ?? "",
      packageId: l.productPackageId ?? "",
      quantity: l.quantity === null ? "" : String(l.quantity),
      skip: false,
    };
  const set = (l: (typeof open)[number], patch: Partial<Choice>) => setChoices((c) => ({ ...c, [l.index]: { ...choiceOf(l), ...patch } }));
  const packagesOf = (productId: string) => products.find((p) => p.id === productId)?.packages ?? [];
  const answered = (c: Choice) => c.skip || (!!c.productId && !!c.packageId && Number(c.quantity) > 0);
  const ready = open.filter((l) => choices[l.index] && answered(choiceOf(l)));

  const send = async (body: object, done: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(json?.error ?? "Not saved. Try again.");
        return;
      }
      if (json?.read?.status === "failed") toast.error("Still can't read it. Open the photo and enter the bill by hand.");
      else toast.success(done);
      setChoices({});
      await mutate();
      onSaved();
    } catch {
      toast.error("Not saved. The connection dropped, try again.");
    } finally {
      setBusy(false);
    }
  };

  if (isLoading || !data) return <Loader2 className="h-4 w-4 animate-spin text-text-3" />;

  return (
    <div className="mb-4 space-y-4">
      {data.photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {data.photos.map((src, i) => (
            <a key={i} href={src.startsWith("data:") ? undefined : src} target="_blank" rel="noreferrer" onClick={(e) => { if (src.startsWith("data:")) { e.preventDefault(); void openPhoto(src); } }} className="block cursor-zoom-in">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt={`Page ${i + 1}`} className="h-32 w-24 rounded-lg border border-line object-cover" />
            </a>
          ))}
        </div>
      )}

      {(!read || read.status === "failed") && (
        <div className="flex items-center gap-3">
          <p className="text-sm text-text-2">{read ? "The system couldn't read this photo." : "The photo hasn't been read yet."}</p>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => send({ action: "read" }, "Read")}>
            {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}Read it again
          </Button>
        </div>
      )}

      {read?.status === "read" && (
        <p className="text-sm text-text-2">
          {[read.supplierName, read.documentNumber, read.documentDate, read.total !== null ? formatRM(read.total) : null].filter(Boolean).join(" · ") || "Nothing but the items could be read."}
        </p>
      )}
      {read?.alreadyIn && (
        <p className="text-sm text-text-2">
          {read.alreadyIn === "bill" ? "These goods were already added with the bill, so stock wasn't changed." : "This paper was photographed twice, so stock was added once."}
        </p>
      )}

      {read?.orderQuestion && (
        <div className="rounded-lg border border-line bg-surface p-3">
          <p className="text-sm font-medium text-text">Is this delivery for this order?</p>
          <p className="mt-0.5 text-sm text-text-2">
            {data.order ? `${data.order.number} · ${new Date(data.order.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} · ${data.order.items.join(", ")}` : "The order was removed."}
          </p>
          <div className="mt-2 flex gap-2">
            {data.order && <Button size="sm" disabled={busy} onClick={() => send({ action: "order", orderId: read.orderQuestion, same: true }, "Order matched")}>Yes, match it</Button>}
            <Button variant="outline" size="sm" disabled={busy} onClick={() => send({ action: "order", orderId: read.orderQuestion, same: false }, "Saved")}>{data.order ? "No, a different delivery" : "Continue without it"}</Button>
          </div>
        </div>
      )}

      {read?.question && (
        <div className="rounded-lg border border-line bg-surface p-3">
          <p className="text-sm font-medium text-text">Is this the bill for this delivery?</p>
          <p className="mt-0.5 text-sm text-text-2">
            {data.bill
              ? `${data.bill.number} · ${formatRM(data.bill.amount)} · ${new Date(data.bill.issueDate).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} · ${data.bill.outlet}`
              : "The bill was removed."}
          </p>
          {read.question.hold && <p className="mt-0.5 text-[13px] text-text-2">{read.question.hold === "bill" ? "The bill's goods" : "These goods"} aren&apos;t in stock until you answer.</p>}
          <div className="mt-2 flex gap-2">
            {data.bill && <Button size="sm" disabled={busy} onClick={() => send({ action: "bill", invoiceId: read.question!.invoiceId, same: true }, "Bill linked")}>Yes, link it</Button>}
            <Button variant="outline" size="sm" disabled={busy} onClick={() => send({ action: "bill", invoiceId: read.question!.invoiceId, same: false }, "Kept apart")}>{data.bill ? "No, a different delivery" : "Continue without it"}</Button>
          </div>
        </div>
      )}

      {needsSupplier && (
        <label className="block max-w-sm text-sm text-text-2">
          Supplier
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-text">
            <option value="">{read?.supplierName ? `${read.supplierName} isn't on our list. Choose one` : "Choose the supplier"}</option>
            {suppliers.filter((s) => s.status === "ACTIVE").map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}

      {open.length > 0 && (
        <div>
          <p className="text-sm font-medium text-text">{open.length} {open.length === 1 ? "line" : "lines"} to link</p>
          <p className="text-[13px] text-text-2">The system remembers your choice for this supplier next time.</p>
          <div className="mt-2 space-y-2">
            {open.map((l) => {
              const c = choiceOf(l);
              const product = products.find((p) => p.id === c.productId);
              return (
                <div key={l.index} className="rounded-lg border border-line bg-surface p-3">
                  <p className="text-sm text-text">{l.text}<span className="text-text-3">{l.quantity !== null ? ` · ${l.quantity} ${l.uom ?? ""}` : " · quantity not clear"}</span></p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select aria-label={`Item for ${l.text}`} value={c.productId} disabled={c.skip} onChange={(e) => set(l, { productId: e.target.value, packageId: packagesOf(e.target.value).length ? "" : LOOSE })} className="min-w-52 flex-1 rounded-md border border-line bg-surface px-2 py-1.5 text-sm">
                      <option value="">Choose the item</option>
                      {products.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                    </select>
                    <Input aria-label={`Quantity of ${l.text}`} type="number" min={0} step="any" value={c.quantity} disabled={c.skip} onChange={(e) => set(l, { quantity: e.target.value })} className="w-24" />
                    <select aria-label={`Package for ${l.text}`} value={c.packageId} disabled={c.skip || !product} onChange={(e) => set(l, { packageId: e.target.value })} className="min-w-36 rounded-md border border-line bg-surface px-2 py-1.5 text-sm">
                      <option value="">Choose the unit</option>
                      {packagesOf(c.productId).map((k) => <option key={k.id} value={k.id}>{k.label || k.name}</option>)}
                      {product && <option value={LOOSE}>Loose {product.baseUom}</option>}
                    </select>
                    <label className="flex items-center gap-1.5 text-sm text-text-2">
                      <input type="checkbox" checked={c.skip} onChange={(e) => set(l, { skip: e.target.checked })} />Not a stock item
                    </label>
                    {!choices[l.index] && answered(c) && <Button variant="outline" size="sm" onClick={() => set(l, {})}>Looks right</Button>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(open.length > 0 || needsSupplier) && (
        <Button
          size="sm"
          disabled={busy || (ready.length === 0 && !supplierId)}
          onClick={() => send({
            action: "link",
            supplierId: supplierId || null,
            lines: ready.map((l) => {
              const c = choiceOf(l);
              return c.skip ? { index: l.index, skip: true } : { index: l.index, productId: c.productId, productPackageId: c.packageId === LOOSE ? null : c.packageId, quantity: Number(c.quantity) };
            }),
          }, "Saved")}
        >
          {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
          {ready.length ? `Save ${ready.length} ${ready.length === 1 ? "line" : "lines"}` : "Save"}
        </Button>
      )}
    </div>
  );
}

/** Browsers don't open a data: address in a new tab, so turn it into a file first. */
async function openPhoto(src: string) {
  const win = window.open("", "_blank");
  const blob = await (await fetch(src)).blob();
  if (win) win.location.href = URL.createObjectURL(blob);
}
