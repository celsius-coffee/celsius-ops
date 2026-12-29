// The office on a phone (owner, 30 Dec 2026: "for mobile also follow gosame"):
// four tabs at the bottom, and every other page is pushed over its tab with
// Back at the top left and no bar. Pure, so the rules are tested; the shell
// draws them (components/office-shell.tsx).
import { locate, type UserProfile } from "@/lib/nav";

export type PhoneTabId = "today" | "chats" | "workspaces" | "you";
export type PhoneTab = { id: PhoneTabId; label: string; href: string };

export const PHONE_TABS: readonly PhoneTab[] = [
  { id: "today", label: "Today", href: "/dashboard" },
  { id: "chats", label: "Chats", href: "/chats" },
  { id: "workspaces", label: "Workspaces", href: "/workspaces" },
  { id: "you", label: "You", href: "/you" },
];

export const isTabPage = (pathname: string): boolean => PHONE_TABS.some((t) => t.href === pathname);

/** Where Back goes when there is no page before this one in the visit. */
export function backHref(pathname: string, user: UserProfile | undefined): string {
  if (pathname.startsWith("/chats/") || pathname === "/inbox") return "/chats";
  if (pathname === "/settings") return "/you";
  if (locate(pathname, user)?.section.placement === "footer") return "/settings";
  return "/workspaces";
}
