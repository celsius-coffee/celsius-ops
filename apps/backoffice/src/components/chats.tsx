"use client";

// The chats a person has in the office, for the phone's Chats tab and its count
// (lib/chat-rows.ts has the rules). What they have opened is kept on the phone.
import { useMemo, useSyncExternalStore } from "react";
import { useInbox } from "@/lib/use-inbox";
import { useFetch } from "@/lib/use-fetch";
import { canAccess, type UserProfile } from "@/lib/nav";
import { chatRows, type ChatRow, type Seen, type SupplierThread } from "@/lib/chat-rows";

const KEY = "office:chats-seen";
const EMPTY: Seen = {};
const listeners = new Set<() => void>();
let seenNow: Seen | null = null;

function readSeen(): Seen {
  if (seenNow) return seenNow;
  try { seenNow = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Seen; } catch { seenNow = {}; }
  return seenNow;
}
const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

/** Mark a chat as opened: an agent's by the items it held, a supplier's by the time. */
export function markSeen(id: string, value: string[] | string) {
  if (JSON.stringify(readSeen()[id]) === JSON.stringify(value)) return;
  seenNow = { ...readSeen(), [id]: value };
  try { window.localStorage.setItem(KEY, JSON.stringify(seenNow)); } catch { /* kept for the visit */ }
  listeners.forEach((l) => l());
}

export function useChats(user: UserProfile | undefined): { rows: ChatRow[]; unread: number; loading: boolean; failed: boolean } {
  const { data: inbox, error: inboxError } = useInbox();
  const suppliers = canAccess(user, "inventory:orders");
  const { data: said, error: saidError } = useFetch<{ threads: SupplierThread[] }>(suppliers ? "/api/inventory/supplier-chats" : null, { refreshInterval: 120_000 });
  const seen = useSyncExternalStore(subscribe, readSeen, () => EMPTY);
  const everyAgent = user?.role === "OWNER" || user?.role === "ADMIN";
  const rows = useMemo(
    // Date.now(): only tells a due date from a time that has passed
    () => chatRows({ items: inbox?.items ?? [], threads: said?.threads ?? [], seen, everyAgent, now: new Date().getTime() }),
    [inbox, said, seen, everyAgent],
  );
  return {
    rows,
    unread: rows.filter((r) => r.unread > 0).length,
    loading: (!inbox && !inboxError) || (suppliers && !said && !saidError),
    failed: !!inboxError || !!saidError || !!inbox?.unavailable?.length,
  };
}
