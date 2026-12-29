"use client";

// You: the phone's last tab. What the rail's foot holds on a computer.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, LogOut, Settings, SunMoon } from "lucide-react";
import { useFetch } from "@/lib/use-fetch";
import { NAV_SECTIONS, getVisibleItems, type UserProfile } from "@/lib/nav";
import { signOut } from "@/components/office-shell";
import { PasswordChangeDialog } from "@/components/password-dialog";
import { useTheme } from "@/components/theme-provider";

const ROW = "flex min-h-[56px] w-full items-center gap-3 border-t border-line px-4 text-left text-base font-medium text-text first:border-t-0 active:bg-sunken";
const ROLE: Record<string, string> = { OWNER: "Owner", ADMIN: "Admin", MANAGER: "Manager" };

export default function YouPage() {
  const { data: user } = useFetch<UserProfile>("/api/auth/me");
  const router = useRouter();
  const { resolved, setTheme } = useTheme();
  if (!user) return null;
  const settings = NAV_SECTIONS.find((s) => s.placement === "footer");
  const where = user.outletName ?? (user.role === "MANAGER" ? null : "all outlets");

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 pb-6 pt-3 md:px-8 md:pt-6">
      <h1 className="hidden text-2xl font-semibold leading-[30px] text-text md:block">You</h1>
      <div className="flex items-center gap-4 rounded-card border border-line bg-surface p-4">
        <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-full bg-brand text-xl font-semibold text-on-brand">{user.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}</span>
        <div className="min-w-0">
          <p className="truncate text-xl font-semibold text-text">{user.name}</p>
          <p className="truncate text-sm text-text-2">{[ROLE[user.role] ?? user.role, where].filter(Boolean).join(", ")}</p>
        </div>
      </div>
      <div className="overflow-hidden rounded-card border border-line bg-surface">
        {settings && getVisibleItems(settings, user).length > 0 && (
          <Link href="/settings" className={ROW}><Settings className="size-5 text-text-2" aria-hidden /><span className="flex-1">Settings</span><ChevronRight className="size-[18px] text-text-3" aria-hidden /></Link>
        )}
        <PasswordChangeDialog hasPassword={user.hasPassword} className={ROW} />
        <div className={ROW + " active:bg-transparent"}>
          <SunMoon className="size-5 text-text-2" aria-hidden /><span className="flex-1">Appearance</span>
          <span role="group" aria-label="Appearance" className="flex rounded-ctl bg-sunken p-0.5">
            {(["light", "dark"] as const).map((t) => (
              <button key={t} type="button" aria-pressed={resolved === t} onClick={() => setTheme(t)}
                className={"h-10 rounded-[6px] px-3.5 text-sm " + (resolved === t ? "bg-raised font-semibold text-text shadow-[var(--shadow-1)]" : "text-text-2")}>
                {t === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </span>
        </div>
      </div>
      <button type="button" onClick={() => void signOut(router.push)} className="flex h-12 w-full items-center justify-center gap-2 rounded-ctl border border-line-2 bg-raised text-base font-medium text-text active:bg-sunken">
        <LogOut className="size-5" aria-hidden /> Sign out
      </button>
    </div>
  );
}
