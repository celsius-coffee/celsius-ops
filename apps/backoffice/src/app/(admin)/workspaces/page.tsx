"use client";

// Workspaces: the menu on a phone. A section with one page opens it; one with
// more opens in place to its pages, one at a time, and is still open when you
// come Back from one of them.
import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useFetch } from "@/lib/use-fetch";
import { NAV_SECTIONS, railPages, type NavSection, type UserProfile } from "@/lib/nav";

const visit: { open: string | null } = { open: null };

export default function WorkspacesPage() {
  const { data: user } = useFetch<UserProfile>("/api/auth/me");
  const [open, setOpen] = useState<string | null>(() => visit.open);
  useEffect(() => { visit.open = open; }, [open]);
  if (!user) return null;
  const toggle = (l: string) => setOpen(open === l ? null : l);
  const sections = NAV_SECTIONS.filter((s) => s.placement !== "footer" && railPages(s, user).length > 0);
  const groups = [...new Set(sections.map((s) => s.group ?? ""))];

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 pb-6 pt-3 md:px-8 md:pt-6">
      <h1 className="hidden text-2xl font-semibold leading-[30px] text-text md:block">Workspaces</h1>
      {groups.map((g) => (
        <section key={g} aria-label={g || "Office"}>
          {g && <h2 className="px-1 pb-2 font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-text-3">{g}</h2>}
          <ul className="overflow-hidden rounded-card border border-line bg-surface">
            {sections.filter((s) => (s.group ?? "") === g).map((s) => <Workspace key={s.label} s={s} user={user} open={open === s.label} onToggle={() => toggle(s.label)} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

const ROW = "flex min-h-[56px] w-full items-center gap-3 px-3.5 text-left text-base font-medium text-text active:bg-sunken";

function Workspace({ s, user, open, onToggle }: { s: NavSection; user: UserProfile; open: boolean; onToggle: () => void }) {
  const pages = railPages(s, user);
  const tile = <span aria-hidden className="grid size-[38px] shrink-0 place-items-center rounded-ctl bg-sunken text-text [&_svg]:size-5">{s.icon}</span>;
  if (pages.length === 1) {
    return <li className="border-t border-line first:border-t-0"><Link href={pages[0].href} className={ROW}>{tile}<span className="flex-1">{s.label}</span><ChevronRight className="size-[18px] text-text-3" aria-hidden /></Link></li>;
  }
  const id = `ws-${s.label.toLowerCase()}`;
  return (
    <li className="border-t border-line first:border-t-0">
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id} className={ROW}>
        {tile}<span className="flex-1">{s.label}</span>
        {open ? <ChevronDown className="size-[18px] text-text-3" aria-hidden /> : <ChevronRight className="size-[18px] text-text-3" aria-hidden />}
      </button>
      {open && (
        <ul id={id} aria-label={`${s.label} pages`} className="border-t border-line">
          {pages.map((p) => (
            <li key={p.label}>
              <Link href={p.href} className="flex min-h-12 items-center pl-[64px] pr-3.5 text-[15px] text-text active:bg-sunken">
                <span className="flex-1">{p.label}</span><ChevronRight className="size-[18px] text-text-3" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
