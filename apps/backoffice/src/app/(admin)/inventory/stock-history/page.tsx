"use client";

import { useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { HistoryLine } from "@/lib/inventory/stock-history";
import { useFetch } from "@/lib/use-fetch";

type Outlet = { id: string; name: string };
type Product = { id: string; name: string; sku: string; baseUom: string };

const PERIODS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
];
const SELECT = "h-10 rounded-ctl border border-line bg-surface px-3 text-sm text-text";

const amount = (n: number) => n.toLocaleString("en-MY", { maximumFractionDigits: 1 });
const signed = (n: number) => (n > 0 ? `+${amount(n)}` : amount(n));
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true,
  });

export default function StockHistoryPage() {
  const [chosenOutlet, setChosenOutlet] = useState("");
  const [days, setDays] = useState(7);
  const [search, setSearch] = useState("");
  const [item, setItem] = useState<Product | null>(null);

  const outlets = useFetch<Outlet[]>("/api/settings/outlets?status=ACTIVE").data ?? [];
  const products = useFetch<Product[]>("/api/inventory/products").data ?? [];
  const outletId = chosenOutlet || outlets[0]?.id;

  const query = new URLSearchParams({ outletId: outletId ?? "", days: String(days), ...(item ? { productId: item.id } : {}) });
  const { data, error, isLoading } = useFetch<{ lines: HistoryLine[]; more: boolean }>(
    outletId ? `/api/inventory/stock-history?${query}` : null,
  );

  const text = search.trim().toLowerCase();
  const matches = item || !text
    ? []
    : products.filter((p) => p.name.toLowerCase().includes(text) || p.sku.toLowerCase().includes(text)).slice(0, 8);

  return (
    <div className="px-4 pt-6 pb-10 md:px-8">
      <div className="mb-5">
        <h2 className="text-2xl font-semibold leading-[30px] tracking-[-0.01em] text-text">Stock history</h2>
        <p className="mt-1.5 text-sm text-text-2">Every change to stock: what moved, why, and who did it.</p>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <select aria-label="Outlet" className={SELECT} value={outletId ?? ""} onChange={(e) => setChosenOutlet(e.target.value)}>
          {outlets.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
        <select aria-label="Period" className={SELECT} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {PERIODS.map((p) => <option key={p.days} value={p.days}>{p.label}</option>)}
        </select>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-3" />
          <Input
            aria-label="Item"
            className="h-10 px-9"
            placeholder="All items. Search for one"
            value={item ? item.name : search}
            onChange={(e) => { setItem(null); setSearch(e.target.value); }}
          />
          {(item || search) && (
            <button aria-label="Show all items" className="absolute right-0 top-0 flex h-10 w-10 items-center justify-center text-text-3"
              onClick={() => { setItem(null); setSearch(""); }}>
              <X className="h-4 w-4" />
            </button>
          )}
          {matches.length > 0 && (
            <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-ctl border border-line bg-surface shadow-sm">
              {matches.map((p) => (
                <button key={p.id} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-sunken"
                  onClick={() => { setItem(p); setSearch(""); }}>
                  <span className="truncate text-text">{p.name}</span>
                  <span className="shrink-0 text-[12px] text-text-3">{p.sku}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <section className="overflow-clip rounded-card border border-line bg-surface">
        <div className="px-4 pt-4 pb-3">
          <h3 className="text-[15px] font-semibold text-text">{item ? item.name : "All items"}</h3>
          <p className="mt-0.5 text-[12px] text-text-3">
            {item ? "Newest first. A day's sales in a row show as one line." : "Newest first, without till sales. Choose an item to see its sales too."}
          </p>
        </div>
        {error ? (
          <p className="border-t border-line px-4 py-10 text-center text-sm text-text-2">The stock history did not load. Refresh the page to try again.</p>
        ) : isLoading || !data ? (
          <div className="flex justify-center border-t border-line py-10"><Loader2 className="h-5 w-5 animate-spin text-text-3" /></div>
        ) : data.lines.length === 0 ? (
          <p className="border-t border-line px-4 py-10 text-center text-sm text-text-2">Nothing moved in this period.</p>
        ) : (
          <ul>
            {data.lines.map((l) => <Line key={l.id} line={l} showItem={!item} />)}
          </ul>
        )}
        {data?.more && (
          <p className="border-t border-line px-4 py-3 text-[12px] text-text-3">Only the newest 300 lines are shown. Choose an item or a shorter period to see the rest.</p>
        )}
      </section>
    </div>
  );
}

function Line({ line: l, showItem }: { line: HistoryLine; showItem: boolean }) {
  return (
    <li className="flex min-h-12 items-start gap-3 border-t border-line px-4 py-2.5">
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-medium text-text">{showItem ? `${l.product}: ${l.what.toLowerCase()}` : l.what}</span>
        <span className="block text-[12px] text-text-3">{[when(l.at), l.by && `by ${l.by}`, l.note].filter(Boolean).join(" · ")}</span>
        {l.short !== null && (
          <span className="block text-[12px] text-warn-text">{amount(l.short)} {l.unit} more was taken than the system had.</span>
        )}
        {l.unrecorded !== null && (
          <span className="block text-[12px] text-warn-text">Stock had changed by {signed(l.unrecorded)} {l.unit} before this, with nothing recorded.</span>
        )}
      </span>
      <span className="shrink-0 text-right">
        <span className="block font-mono text-[14px] font-semibold text-text">{signed(l.change)} {l.unit}</span>
        <span className="block font-mono text-[12px] text-text-3">{amount(l.before)} to {amount(l.after)}</span>
      </span>
    </li>
  );
}
