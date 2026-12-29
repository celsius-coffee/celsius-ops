"use client";

// Celsius Office shell: the rail, the page header, the page tabs and the
// phone's tabs. Gosamē Office's shape with Celsius brand values
// (styles/celsius-ui/tokens.css; owner, 30 Dec 2026: "ok build the new office"):
//   - Rail 236 px: Today, Inbox, then one row per section in its group (Sell,
//     Make and supply, Run the business) and Settings last; the open section's
//     pages nest under it.
//   - Header 56 px with the crumb (Section / Page).
//   - Page tabs: the current page's views as underline tabs, only when it has
//     more than one.
//   - Phone (lib/phone-tabs.ts): four tabs, Today · Chats · Workspaces · You.
//     A tab's page has its name large with Search beside it; every other page
//     is pushed over it: Back, its workspace's name, the section's pages as a
//     sticky row under the bar, and no tab bar.
// Everything is read from lib/nav.tsx, so the rail, the crumb, the tabs, ⌘K and
// the route gate can never disagree. URLs and permissions are untouched.

import Link from "next/link";
import Image from "next/image";
import { Fragment, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, Inbox, LayoutDashboard, LayoutGrid, LogOut, MessageCircle, Moon, Search, Settings, Sun } from "lucide-react";
import { SidebarContent, SidebarFooter, SidebarHeader, useSidebar } from "@/components/ui/sidebar";
import { useTheme } from "@/components/theme-provider";
import { useInbox } from "@/lib/use-inbox";
import { useChats } from "@/components/chats";
import { PHONE_TABS, backHref, isTabPage, type PhoneTabId } from "@/lib/phone-tabs";
import { roleByKey } from "@celsius/agents/src/roles";
import {
  DASHBOARD_HOME_MODULE,
  NAV_SECTIONS,
  canAccess,
  getVisibleItems,
  locate,
  pathMatchesSection,
  railPages,
  type NavSection,
  type UserProfile,
} from "@/lib/nav";

export const openCommandPalette = () => window.dispatchEvent(new Event("celsius:open-palette"));

const isHome = (p: string) => p === "/" || p === "/dashboard";
const isInbox = (p: string) => p === "/inbox";
const isSettingsHome = (p: string) => p === "/settings";
const initials = (name: string) => name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();

export async function signOut(go: (href: string) => void) {
  await fetch("/api/auth/logout", { method: "POST" });
  go("/login");
}

// ─── Rail ───────────────────────────────────────────────────────────────

function RailRow({
  href, icon, label, active, onNavigate, count,
}: { href: string; icon: React.ReactNode; label: string; active: boolean; onNavigate: () => void; count?: number }) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      title={label}
      className={
        "relative flex h-7 items-center gap-2.5 rounded-ctl px-2.5 text-sm transition-colors max-md:h-11 " +
        "group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 " +
        "[&_svg]:size-[17px] [&_svg]:shrink-0 " +
        (active
          ? "bg-rail-2 font-medium text-rail-text shadow-[0_0_0_1px_var(--rail-line)]"
          : "text-rail-text-2 hover:bg-rail-2 hover:text-rail-text")
      }
    >
      {icon}
      <span className="truncate group-data-[collapsible=icon]:hidden">{label}</span>
      {count ? (
        <span className="ml-auto rounded-full bg-danger-soft px-1.5 font-mono text-[11px] font-semibold leading-[18px] text-danger-text group-data-[collapsible=icon]:hidden">
          {count}
        </span>
      ) : active ? (
        <span aria-hidden className="ml-auto size-[7px] shrink-0 rounded-full bg-brand group-data-[collapsible=icon]:hidden" />
      ) : null}
    </Link>
  );
}

export function Rail({ user, onLogout, extra }: { user: UserProfile; onLogout: () => void; extra?: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const { isMobile, setOpenMobile } = useSidebar();
  const close = () => { if (isMobile) setOpenMobile(false); };
  const placement = locate(pathname, user);
  const rail = NAV_SECTIONS.filter((s) => s.placement !== "footer");
  const settings = NAV_SECTIONS.find((s) => s.placement === "footer");
  const hasSettings = settings ? getVisibleItems(settings, user).length > 0 : false;
  const settingsOn = isSettingsHome(pathname) || (settings ? pathMatchesSection(pathname, settings) : false);
  const visibleRail = rail.filter((s) => getVisibleItems(s, user)[0]);
  const { data: inbox } = useInbox();
  const inboxCount = inbox?.counts?.total ?? 0;

  return (
    <>
      <SidebarHeader className="px-3 pt-4 pb-0">
        <div className="flex items-center gap-2.5 px-1.5 pb-4 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <Image src="/images/celsius-logo-sm.jpg" alt="Celsius" width={32} height={32} className="size-8 shrink-0 rounded-ctl" />
          <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
            <p className="font-heading text-base font-bold leading-[18px] text-rail-text">Celsius</p>
            <p className="text-xs text-rail-text-2">Office</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => { close(); openCommandPalette(); }}
          className="mb-3 flex h-8 items-center justify-between rounded-ctl border border-rail-line bg-rail-2 px-2.5 text-[13px] text-rail-text-2 hover:text-rail-text group-data-[collapsible=icon]:hidden max-md:h-11"
        >
          <span className="flex items-center gap-2"><Search className="size-3.5" />Jump to…</span>
          <kbd className="font-mono text-[11px] max-md:hidden">⌘K</kbd>
        </button>
      </SidebarHeader>

      <SidebarContent className="scrollbar-thin px-3 pb-3">
        <nav aria-label="Main" className="flex flex-col gap-0.5">
          <RailRow href="/dashboard" icon={<LayoutDashboard />} label="Today" active={isHome(pathname)} onNavigate={close} />
          <RailRow href="/inbox" icon={<Inbox />} label="Inbox" active={isInbox(pathname)} onNavigate={close} count={inboxCount || undefined} />

          {visibleRail.map((section: NavSection, i) => {
            const first = getVisibleItems(section, user)[0]?.href;
            if (!first) return null;
            const open = pathMatchesSection(pathname, section);
            const pages = open ? railPages(section, user) : [];
            const groupLabel = section.group && section.group !== visibleRail[i - 1]?.group ? section.group : undefined;
            return (
              <Fragment key={section.label}>
                {groupLabel && (
                  <p className="px-2.5 pt-4 pb-1.5 font-mono text-[11px] font-semibold uppercase leading-[14px] tracking-[0.06em] text-rail-text-2 group-data-[collapsible=icon]:hidden">
                    {groupLabel}
                  </p>
                )}
                {section.dividerBefore && !section.group && <div aria-hidden className="mx-2.5 my-2 h-px bg-rail-line" />}
                <RailRow href={first} icon={section.icon} label={section.label} active={open} onNavigate={close} />
                {open && pages.length > 1 && (
                  <div className="flex flex-col group-data-[collapsible=icon]:hidden">
                    {pages.map((p) => {
                      const current = placement?.page === p;
                      return (
                        <Link
                          key={p.label}
                          href={p.href}
                          onClick={close}
                          aria-current={current ? "page" : undefined}
                          className={
                            "flex h-[26px] items-center truncate rounded-ctl pl-[37px] pr-2.5 text-[13px] max-md:h-10 " +
                            (current ? "font-medium text-rail-text" : "text-rail-text-2 hover:text-rail-text")
                          }
                        >
                          {p.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </Fragment>
            );
          })}
          {hasSettings && (
            <div className="pt-4">
              <RailRow href="/settings" icon={<Settings />} label="Settings" active={settingsOn} onNavigate={close} />
            </div>
          )}
        </nav>
      </SidebarContent>

      <SidebarFooter className="px-3 pb-3">
        <div className="border-t border-rail-line pt-2.5">
          <div className="flex items-center gap-2.5 group-data-[collapsible=icon]:justify-center">
            <div className="flex size-[30px] shrink-0 items-center justify-center rounded-full bg-rail-2 text-xs font-semibold text-rail-text shadow-[0_0_0_1px_var(--rail-line)]">
              {initials(user.name)}
            </div>
            <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
              <p className="truncate text-[13px] font-medium text-rail-text">{user.name}</p>
              <p className="truncate text-xs text-rail-text-2">{user.outletName ?? (user.role === "OWNER" || user.role === "ADMIN" ? "All outlets" : user.role)}</p>
            </div>
          </div>
          <div className="mt-1.5 flex items-center gap-1 group-data-[collapsible=icon]:hidden">
            <div className="min-w-0 flex-1">{extra}</div>
            <ThemeButton />
            <button
              type="button"
              onClick={onLogout}
              title="Sign out"
              aria-label="Sign out"
              className="flex size-7 shrink-0 items-center justify-center rounded-ctl text-rail-text-2 hover:bg-rail-2 hover:text-rail-text max-md:size-11"
            >
              <LogOut className="size-[17px]" />
            </button>
          </div>
        </div>
      </SidebarFooter>
    </>
  );
}

function ThemeButton() {
  const { resolved, setTheme } = useTheme();
  const dark = resolved === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      title={dark ? "Light mode" : "Dark mode"}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      className="flex size-7 shrink-0 items-center justify-center rounded-ctl text-rail-text-2 hover:bg-rail-2 hover:text-rail-text max-md:size-11"
    >
      {dark ? <Sun className="size-[17px]" /> : <Moon className="size-[17px]" />}
    </button>
  );
}

// ─── Header (desktop) and top bar (phone) ───────────────────────────────

// Pages opened since Office loaded: Back returns to the page before this one
// only when there is one, else to the tab the page belongs under.
let opened = 0;
let swapped = false; // a tab swaps the page in place: it adds nothing to go back to
const swap = () => { swapped = true; };

function useBack(user: UserProfile) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current !== null && last.current !== pathname && !swapped) opened++;
    swapped = false;
    last.current = pathname;
  }, [pathname]);
  return () => {
    if (opened > 0) { opened = Math.max(0, opened - 2); router.back(); }
    else router.push(backHref(pathname, user));
  };
}

/** What the phone's bar calls a page: the tab, the agent, the setting, else its workspace. */
function phoneTitle(pathname: string, user: UserProfile): string {
  const tab = PHONE_TABS.find((t) => t.href === pathname);
  if (tab) return tab.label;
  if (isInbox(pathname)) return "Inbox";
  if (isSettingsHome(pathname)) return "Settings";
  if (pathname.startsWith("/chats/")) return roleByKey(pathname.split("/")[2])?.name ?? "Chat";
  const p = locate(pathname, user);
  if (!p) return "Celsius Office";
  return p.section.placement === "footer" ? viewLabel(p) ?? "Settings" : p.section.label;
}

const viewLabel = (p: NonNullable<ReturnType<typeof locate>>) => p.page?.tabs.find((t) => t.href === p.href)?.label ?? p.page?.label;

export function OfficeHeader({ user }: { user: UserProfile }) {
  const pathname = usePathname() ?? "";
  const back = useBack(user);
  const placement = locate(pathname, user);
  const settings = placement?.section.placement === "footer";
  const sectionLabel = isHome(pathname) ? "Today" : isInbox(pathname) ? "Inbox" : isSettingsHome(pathname) ? "Settings" : placement?.section.label;
  const pageLabel = placement && settings ? viewLabel(placement) : placement?.page && placement.pages.length > 1 ? placement.page.label : undefined;
  const title = phoneTitle(pathname, user);
  const tab = isTabPage(pathname);

  return (
    <header className={"sticky top-0 z-20 flex min-h-14 items-center gap-2 bg-bg/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-bg/80 md:border-b md:border-line md:px-8 print:hidden" + (tab ? " max-md:pt-2" : " max-md:pl-1 max-md:pr-2")}>
      {tab ? (
        <>
          <p className="min-w-0 flex-1 truncate font-heading text-[30px] font-bold leading-9 text-text md:hidden">{title}</p>
          <button
            type="button"
            onClick={openCommandPalette}
            aria-label="Search pages and people"
            className="flex h-11 items-center gap-2 rounded-full bg-sunken px-4 text-[15px] text-text-2 active:bg-line md:hidden"
          >
            <Search className="size-[18px]" aria-hidden /> Search
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={back} aria-label="Back" className="flex size-11 shrink-0 items-center justify-center rounded-full text-text active:bg-sunken md:hidden">
            <ChevronLeft className="size-6" />
          </button>
          <p className="min-w-0 flex-1 truncate text-[17px] font-semibold text-text md:hidden">{title}</p>
          <button type="button" onClick={openCommandPalette} aria-label="Search pages and people" className="flex size-11 shrink-0 items-center justify-center rounded-full text-text-2 active:bg-sunken md:hidden">
            <Search className="size-5" />
          </button>
        </>
      )}
      {/* Desktop: crumb */}
      <nav aria-label="Breadcrumb" className="hidden min-w-0 flex-1 truncate text-[13px] text-text-3 md:block">
        {pageLabel ? (
          <>
            {settings ? <Link href="/settings" className="hover:text-text">{sectionLabel}</Link> : sectionLabel} / <span className="font-medium text-text">{pageLabel}</span>
          </>
        ) : (
          <span className="font-medium text-text">{sectionLabel ?? title}</span>
        )}
      </nav>
    </header>
  );
}

// ─── Page tabs ──────────────────────────────────────────────────────────

const tabClass = (on: boolean) =>
  "flex h-9 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-[13px] transition-colors -mb-px max-md:h-11 max-md:text-[15px] " +
  (on ? "border-text font-semibold text-text" : "border-transparent text-text-2 hover:text-text");

/** A row of links that keeps the open one in view when it is wider than the screen. */
function TabRow({ label, className, current, children }: { label: string; className: string; current?: string; children: React.ReactNode }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row.current && on) row.current.scrollLeft = on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2;
  }, [current]);
  return <nav ref={row} aria-label={label} className={"scrollbar-none relative flex overflow-x-auto px-4 md:px-8 " + className}>{children}</nav>;
}

export function PageTabs({ user }: { user: UserProfile }) {
  const pathname = usePathname() ?? "";
  const placement = isHome(pathname) ? undefined : locate(pathname, user);
  // Settings is one searchable page: its pages carry a way back, not tabs.
  if (!placement || placement.section.placement === "footer") return null;
  const { section, page, href, pages } = placement;
  const tabs = page && page.tabs.length > 1 ? page.tabs : [];
  if (pages.length < 2 && tabs.length === 0) return null;
  return (
    <>
      {/* Phone: the workspace's pages, sticky under the bar (the rail is hidden there) */}
      {pages.length > 1 && (
        <div className="sticky top-14 z-10 border-b border-line bg-bg md:hidden print:hidden">
          <TabRow label={`${section.label} pages`} className="-mb-px px-1" current={page?.label}>
            {pages.map((p) => (
              <Link key={p.label} href={p.href} replace onClick={() => { if (p !== page) swap(); }} aria-current={p === page ? "page" : undefined} className={tabClass(p === page)}>
                {p.label}
              </Link>
            ))}
          </TabRow>
        </div>
      )}
      {tabs.length > 0 && (
        <TabRow label={`${page?.label} views`} current={href} className="border-line max-md:gap-2 max-md:pt-3 md:border-b print:hidden">
          {tabs.map((t) => {
            const on = t.href === href;
            return (
              <Link
                key={t.href}
                href={t.href}
                replace
                onClick={() => { if (!on) swap(); }}
                aria-current={on ? "page" : undefined}
                className={
                  "shrink-0 whitespace-nowrap transition-colors max-md:flex max-md:h-10 max-md:items-center max-md:rounded-full max-md:border max-md:px-3.5 max-md:text-[14px] " +
                  "md:-mb-px md:flex md:h-9 md:items-center md:border-b-2 md:px-3 md:text-[13px] " +
                  (on ? "font-semibold text-text max-md:border-text max-md:bg-raised md:border-text" : "text-text-2 hover:text-text max-md:border-line-2 md:border-transparent")
                }
              >
                {t.label}
              </Link>
            );
          })}
        </TabRow>
      )}
    </>
  );
}

// ─── Phone tab bar ──────────────────────────────────────────────────────

const TAB_ICON: Record<Exclude<PhoneTabId, "you">, typeof Inbox> = { today: LayoutDashboard, chats: MessageCircle, workspaces: LayoutGrid };

export function PhoneTabBar({ user }: { user: UserProfile }) {
  const pathname = usePathname() ?? "";
  const { isMobile } = useSidebar();
  // Only a phone reads the chats for the count, and only where the bar shows.
  return isMobile && isTabPage(pathname) ? <PhoneTabs user={user} pathname={pathname} /> : null;
}

function PhoneTabs({ user, pathname }: { user: UserProfile; pathname: string }) {
  const { unread } = useChats(user);
  const tabs = PHONE_TABS.filter((t) => t.id !== "today" || canAccess(user, DASHBOARD_HOME_MODULE));
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-tab pb-[max(env(safe-area-inset-bottom),12px)] md:hidden print:hidden"
    >
      {tabs.map((t) => {
        const on = pathname === t.href;
        const Icon = t.id === "you" ? null : TAB_ICON[t.id];
        return (
          <Link
            key={t.id}
            href={t.href}
            replace
            onClick={() => { if (!on) swap(); }}
            aria-current={on ? "page" : undefined}
            className={"relative flex min-h-[52px] flex-1 flex-col items-center gap-[3px] pt-2 text-[11px] " + (on ? "font-semibold text-brand-text" : "text-text-2")}
          >
            {Icon ? (
              <Icon className="size-6" strokeWidth={on ? 2.1 : 1.8} aria-hidden />
            ) : (
              <span aria-hidden className={"flex size-6 items-center justify-center rounded-full bg-brand text-[10px] font-semibold text-on-brand" + (on ? " ring-2 ring-brand ring-offset-1 ring-offset-tab" : "")}>
                {initials(user.name)}
              </span>
            )}
            {t.label}
            {t.id === "chats" && unread > 0 && (
              <span className="absolute left-[calc(50%+7px)] top-1 min-w-[17px] rounded-full bg-danger px-1 text-center font-mono text-[10px] font-semibold leading-[17px] text-on-brand">
                {unread > 99 ? "99+" : unread}<span className="sr-only"> chats with something new</span>
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
