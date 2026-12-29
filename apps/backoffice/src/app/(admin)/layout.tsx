"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Sidebar, SidebarInset, SidebarProvider, SidebarRail } from "@/components/ui/sidebar";
import { PullToRefresh } from "@/components/pull-to-refresh";
import { CommandPalette } from "@/components/command-palette";
import { OfficeHeader, PageTabs, PhoneTabBar, Rail, signOut } from "@/components/office-shell";
import { useUsageTracking } from "@/components/usage-tracker";
import { isTabPage } from "@/lib/phone-tabs";

import { PasswordChangeDialog } from "@/components/password-dialog";
import { useFetch } from "@/lib/use-fetch";
import {
  NAV_SECTIONS,
  DASHBOARD_HOME_MODULE,
  canAccess,
  firstAccessibleHref,
  type UserProfile,
} from "@/lib/nav";

// Nav structure, RBAC (canAccess), and active-state helpers live in
// lib/nav.tsx — shared with the ⌘K palette's page index. This file is just
// the chrome: auth/redirect guards and the page shell (components/office-shell.tsx).

// ─── Admin Layout ───────────────────────────────────────────────────────

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();

  const { data: user, isLoading } = useFetch<UserProfile>("/api/auth/me");
  // Settings › Office Usage: one view per page, once signed in.
  useUsageTracking(user ? pathname : null);

  // Redirect to login if not authenticated, or if a STAFF session somehow
  // reached the backoffice (login API only issues sessions to OWNER/ADMIN/
  // MANAGER, but a stale or cross-subdomain cookie could land here).
  useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.push("/login");
      return;
    }
    if (!["OWNER", "ADMIN", "MANAGER"].includes(user.role)) {
      router.push("/login?reason=role");
    }
  }, [isLoading, user, router]);

  // Block direct URL access to unauthorized pages
  useEffect(() => {
    if (!user || !pathname) return;
    // OWNER and ADMIN bypass all checks (including the home dashboard).
    if (user.role === "ADMIN" || user.role === "OWNER") return;

    // Home (/dashboard) is now gated on the Sales dashboard grant. A manager
    // without it is routed to their first accessible page; a manager with no
    // accessible page at all stays here — /dashboard remains the ultimate safe
    // harbour, so this can never become a redirect loop. (No "empty moduleAccess
    // = full access" escape: canAccess denies every gated item when moduleAccess
    // is empty, keeping direct-URL access consistent with the sidebar.)
    if (pathname === "/dashboard" || pathname === "/") {
      if (canAccess(user, DASHBOARD_HOME_MODULE)) return;
      const dest = firstAccessibleHref(user);
      if (dest) router.replace(dest);
      return;
    }

    // Match the current path to the MOST SPECIFIC (longest-href) nav item, then
    // gate on that item's module. Longest-match mirrors the sidebar's active-link
    // logic so a broad parent (e.g. the Settings "Hub") can't shadow a specific
    // sibling (e.g. /settings/staff) and wrongly bounce the user.
    let best: { href: string; moduleKey?: string } | undefined;
    for (const section of NAV_SECTIONS) {
      const allItems = [
        ...(section.items ?? []),
        ...(section.subgroups?.flatMap((sg) => sg.items) ?? []),
      ];
      for (const item of allItems) {
        if (pathname === item.href || pathname.startsWith(item.href + "/")) {
          if (!best || item.href.length > best.href.length) best = item;
        }
      }
    }
    if (best?.moduleKey && !canAccess(user, best.moduleKey)) {
      // Send them somewhere they can actually use, not a home they may not hold.
      router.replace(firstAccessibleHref(user) ?? "/dashboard");
    }
  }, [user, pathname, router]);

  const handleLogout = () => signOut(router.push);

  // Loading state
  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-brand-offwhite">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-ink border-t-transparent" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <SidebarProvider
      className="h-svh overflow-hidden print:h-auto print:overflow-visible"
      style={{ "--sidebar-width": "236px" } as React.CSSProperties}
    >
      {/* Rail is app chrome — never printed (contents = transparent on screen). */}
      <div className="contents print:hidden">
        <Sidebar collapsible="icon" className="border-r border-rail-line">
          <Rail user={user} onLogout={handleLogout} extra={<PasswordChangeDialog hasPassword={user.hasPassword} />} />
          <SidebarRail />
        </Sidebar>
      </div>
      <SidebarInset className="min-w-0 bg-bg print:overflow-visible">
        <PullToRefresh
          onRefresh={async () => { window.location.reload(); }}
          className={"flex-1 overflow-y-auto overflow-x-hidden md:pb-0 print:overflow-visible print:h-auto print:pb-0 " + (isTabPage(pathname ?? "") ? "pb-[calc(76px+env(safe-area-inset-bottom))]" : "pb-[env(safe-area-inset-bottom)]")}
          disabled={pathname?.startsWith("/inventory/supplier-chats") ?? false}
        >
          <OfficeHeader user={user} />
          <PageTabs user={user} />
          {children}
        </PullToRefresh>
        <PhoneTabBar user={user} />
      </SidebarInset>
      {/* Global ⌘K palette — toggles via Cmd/Ctrl+K, the rail's Jump to, or the phone search */}
      <CommandPalette />
    </SidebarProvider>
  );
}
