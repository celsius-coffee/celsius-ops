"use client";

// Settings: one searchable page instead of a long menu (owner, 30 Dec 2026, the
// new office). Every row opens its own page; a person sees only what they may change.
import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { useFetch } from "@/lib/use-fetch";
import { NAV_SECTIONS, canAccess, railPages, type UserProfile } from "@/lib/nav";

const SAYS: Record<string, string> = {
  "/settings/outlets": "Address, opening hours, tables",
  "/pos/settings": "Receipts and payment types",
  "/pos/printers": "Kitchen and receipt printers",
  "/pos/table-qr": "Codes customers scan to order",
  "/pickup/settings": "Pickup times and ordering rules",
  "/pickup/splash-posters": "Posters in the pickup app",
  "/settings/staff": "Who can open what",
  "/settings/rules": "Who approves orders, claims and leave",
  "/hr/settings": "Leave, overtime, public holidays, payroll items",
  "/inventory/groups": "How stock items are grouped",
  "/settings/stock-count": "Which day each outlet counts",
  "/finance/coa": "Chart of accounts",
  "/loyalty/settings": "How customers earn points",
  "/loyalty/tiers": "Levels and what each one gets",
  "/loyalty/promotions": "Automatic discounts",
  "/loyalty/missions": "Challenges in the pickup app",
  "/loyalty/mystery": "What the mystery reward can give",
  "/loyalty/admin-claimables": "Rewards staff can give by hand",
  "/loyalty/all-rewards": "Every reward in use",
  "/reviews/settings": "Google accounts and reply style",
  "/ads/settings": "Google Ads account",
  "/settings/integrations": "WhatsApp, bank feed, Grab, Google",
  "/ops/categories": "How SOPs are grouped",
  "/settings/usage": "Which pages people open",
  "/settings/system": "Health and maintenance",
};

export default function SettingsPage() {
  const { data: user } = useFetch<UserProfile>("/api/auth/me");
  const [q, setQ] = useState("");
  const section = NAV_SECTIONS.find((s) => s.placement === "footer")!;
  const needle = q.trim().toLowerCase();
  const groups = railPages(section, user)
    .map((g) => ({ label: g.label, items: g.tabs.filter((t) => canAccess(user, t.moduleKey) && `${g.label} ${t.label} ${SAYS[t.href] ?? ""}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="mx-auto max-w-5xl px-4 pb-10 pt-4 md:px-8 md:pt-6">
      <h1 className="text-2xl font-semibold leading-[30px] tracking-[-0.01em] text-text max-md:sr-only">Settings</h1>
      <label className="relative block max-w-md md:mt-4">
        <span className="sr-only">Search settings</span>
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-text-3" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search settings" type="search"
          className="h-11 w-full rounded-full border border-line-2 bg-raised pl-10 pr-4 text-base text-text placeholder:text-text-3 md:h-10 md:text-sm" />
      </label>
      {user && groups.length === 0 && <p className="mt-6 text-sm text-text-2">{needle ? `No setting matches "${q.trim()}".` : "There are no settings for you to change."}</p>}
      <div className="mt-6 grid items-start gap-6 md:grid-cols-2">
        {groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h2 className="px-1 pb-2 text-sm font-semibold text-text">{g.label}</h2>
            <ul className="overflow-hidden rounded-card border border-line bg-surface">
              {g.items.map((t) => (
                <li key={t.href} className="border-t border-line first:border-t-0">
                  <Link href={t.href} className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-sunken/60 active:bg-sunken">
                    <span className="text-text-2" aria-hidden>{t.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-medium text-text md:text-sm">{t.label}</span>
                      {SAYS[t.href] && <span className="block text-[13px] text-text-3">{SAYS[t.href]}</span>}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-text-3" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
