"use client";

// The pieces Today and Sales are made of: number tiles, cards, bars, a heat
// map, a table. Colours come from the Celsius UI tokens, so both themes work.
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const rm0 = (n: number | null | undefined) => (n == null ? "–" : `${n < 0 ? "−" : ""}RM${Math.abs(Math.round(n)).toLocaleString("en-MY")}`);
export const rm2 = (n: number | null | undefined) => (n == null ? "–" : `RM${n.toFixed(2)}`);
export const whole = (n: number | null | undefined) => (n == null ? "–" : Math.round(n).toLocaleString("en-MY"));
export const pct0 = (n: number | null | undefined) => (n == null ? "–" : `${Math.round(n)}%`);
export const kilo = (n: number) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n)));
export const hour12 = (h: number) => `${((h + 11) % 12) + 1} ${h % 24 >= 12 ? "PM" : "AM"}`;

export type Tone = "ok" | "bad" | "off";
export type DeltaInfo = { text: string; tone: Tone } | null;

/** "+4.2%" with its colour; null when there is nothing before to compare with. */
export function pctDelta(now: number | null, before: number | null, higherIsGood = true): DeltaInfo {
  if (now == null || before == null || before === 0) return null;
  const p = (now / before - 1) * 100;
  if (Math.abs(p) < 0.05) return { text: "0%", tone: "off" };
  return { text: `${p < 0 ? "−" : "+"}${Math.abs(p).toFixed(Math.abs(p) >= 100 ? 0 : 1)}%`, tone: p > 0 === higherIsGood ? "ok" : "bad" };
}
export function ptsDelta(now: number | null, before: number | null): DeltaInfo {
  if (now == null || before == null) return null;
  const d = Math.round(now) - Math.round(before);
  return { text: `${d < 0 ? "−" : d > 0 ? "+" : ""}${Math.abs(d)} pts`, tone: d === 0 ? "off" : d > 0 ? "ok" : "bad" };
}

const PILL: Record<Tone, string> = { ok: "bg-ok-soft text-ok-text", bad: "bg-danger-soft text-danger-text", off: "bg-sunken text-text-2" };
export function Delta({ d }: { d: DeltaInfo }) {
  return d ? <span className={"inline-block whitespace-nowrap rounded-full px-1.5 text-[11px] font-medium leading-[18px] " + PILL[d.tone]}>{d.text}</span> : null;
}

export function Tile({ label, value, delta, note, href, loading }: { label: string; value: string; delta?: DeltaInfo; note?: ReactNode; href?: string; loading?: boolean }) {
  const body = (
    <>
      <span className="block text-[12px] text-text-2">{label}</span>
      {loading ? (
        <span className="mt-1.5 block h-7 w-20 animate-pulse rounded bg-sunken" />
      ) : (
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5">
          <span className="text-[22px] font-semibold leading-8 lg:text-[20px] tracking-[-0.01em] tabular-nums text-text">{value}</span>
          <Delta d={delta ?? null} />
        </span>
      )}
      <span className="block min-h-4 truncate text-[12px] leading-4 text-text-3">{loading ? "" : note}</span>
    </>
  );
  const cls = "block min-w-0 bg-surface px-3.5 py-3";
  return href ? <Link href={href} className={cls + " transition-colors hover:bg-raised active:bg-sunken"}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** One panel of tiles with hairlines between them. `count` fills the last row. */
export function Tiles({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  return (
    <section aria-label={label} className="grid grid-cols-2 gap-px overflow-hidden rounded-card border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">
      {children}
      {count % 2 === 1 && <span aria-hidden className="bg-surface sm:hidden" />}
    </section>
  );
}

export function Panel({ title, sub, action, foot, className, children }: { title: string; sub?: ReactNode; action?: ReactNode; foot?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn("flex min-w-0 flex-col rounded-card border border-line bg-surface p-4 md:p-5", className)}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-text">{title}</h2>
          {sub && <p className="text-[13px] text-text-2">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
      {foot && <div className="mt-3 text-[12px] text-text-3">{foot}</div>}
    </section>
  );
}

export const MoreLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="inline-flex min-h-8 items-center text-[13px] font-medium text-brand-text hover:underline max-md:min-h-11">{children}</Link>
);

export function Chips<T extends string>({ label, options, value, onPick }: { label: string; options: { key: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o.key} type="button" aria-pressed={o.key === value} onClick={() => onPick(o.key)}
          className={"h-8 rounded-full border px-3 text-[13px] max-md:h-10 " + (o.key === value ? "border-text bg-raised font-semibold text-text" : "border-line text-text-2 hover:text-text")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export const selectClass = "h-10 min-w-0 rounded-ctl border border-line bg-surface px-3 text-sm text-text focus:border-ink focus:outline-none max-md:h-11 max-md:flex-1";

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-text-2">
      {items.map((i) => <li key={i.label} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: i.color }} />{i.label}</li>)}
    </ul>
  );
}

export type Bar = { key: string; label: string; value: number; ghost?: number; tip: string; text?: string; color?: string; /** where a floating bar starts */ base?: number };

/** Upright bars. `ghost` draws the period before behind each bar; `base` floats a bar. */
export function Columns({ bars, height = 200, min = 0, label }: { bars: Bar[]; height?: number; min?: number; label: string }) {
  const top = Math.max(min + 1, ...bars.map((b) => Math.max(b.value, b.ghost ?? 0)));
  const y = (v: number) => (Math.max(0, v - min) / (top - min)) * 88;
  return (
    <div role="img" aria-label={label}>
      <div className="flex items-end gap-[3px] border-b border-line" style={{ height }}>
        {bars.map((b, i) => {
          const from = y(b.base ?? min), to = y(b.value);
          return (
            <div key={b.key} className="group relative h-full min-w-0 flex-1">
              {b.ghost != null && <span className="absolute inset-x-0 bottom-0 rounded-t-[4px] bg-line-2" style={{ height: `${y(b.ghost)}%` }} />}
              <span className="absolute rounded-t-[4px]" style={{ left: b.ghost != null ? "22%" : 0, right: b.ghost != null ? "22%" : 0, bottom: `${from}%`, height: `max(${Math.max(0, to - from)}%, ${b.value ? "2px" : "0px"})`, background: b.color ?? "var(--c1)" }} />
              {b.text && <span className="absolute inset-x-[-12px] text-center text-[11px] font-medium tabular-nums text-text-2" style={{ bottom: `calc(${to}% + 2px)` }}>{b.text}</span>}
              <span className={"pointer-events-none absolute top-0 z-10 hidden w-max max-w-52 rounded-ctl bg-ink px-2 py-1 text-[12px] text-on-ink group-hover:block " + (i < bars.length / 3 ? "left-0" : i > (bars.length * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2")}>{b.tip}</span>
            </div>
          );
        })}
      </div>
      <div className="flex gap-[3px]">
        {bars.map((b) => <span key={b.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap pt-1 text-center text-[11px] text-text-3"><span className="inline-block -translate-x-0">{b.label}</span></span>)}
      </div>
    </div>
  );
}

export function Rows({ rows }: { rows: { label: string; value: number; text: string }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[96px_minmax(0,1fr)_auto] items-center gap-3 text-[13px] md:grid-cols-[120px_minmax(0,1fr)_auto]">
          <span className="truncate text-text">{r.label}</span>
          <span className="h-2.5 rounded-full bg-sunken"><span className="block h-full rounded-full" style={{ width: `${(r.value / top) * 100}%`, background: "var(--c1)" }} /></span>
          <span className="min-w-20 text-right tabular-nums text-text-2">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

export type Col = { label: string; right?: boolean };
/** A plain table that scrolls inside its card on a phone; the first column stays in view. */
export function DataTable({ cols, rows, total, label }: { cols: Col[]; rows: ReactNode[][]; total?: ReactNode[]; label: string }) {
  const cell = (i: number) => (cols[i].right ? "whitespace-nowrap text-right tabular-nums " : "text-left ") + (i === 0 ? "sticky left-0 bg-surface pr-3 " : "pl-3 ");
  return (
    <div className="-mx-4 overflow-x-auto px-4 md:-mx-5 md:px-5" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full text-[13px]">
        <thead><tr className="border-b border-line text-[12px] text-text-3">{cols.map((c, i) => <th key={i} scope="col" className={cell(i) + "pb-2 font-medium"}>{c.label}</th>)}</tr></thead>
        <tbody className="text-text">
          {rows.map((r, k) => <tr key={k} className="border-b border-line last:border-0">{r.map((v, i) => <td key={i} className={cell(i) + "py-2.5"}>{v}</td>)}</tr>)}
        </tbody>
        {total && <tfoot><tr className="border-t border-line-2 font-semibold text-text">{total.map((v, i) => <td key={i} className={cell(i) + "py-2.5"}>{v}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}

export const WithDelta = ({ value, d }: { value: string; d: DeltaInfo }) => <span className="inline-flex items-center justify-end gap-1.5">{value} <Delta d={d} /></span>;

export function Failed({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-card border border-line bg-danger-soft px-4 py-3 text-sm text-danger-text">{children}</p>;
}
export const Wait = ({ className }: { className?: string }) => <div aria-hidden className={cn("animate-pulse rounded-card bg-sunken", className)} />;
