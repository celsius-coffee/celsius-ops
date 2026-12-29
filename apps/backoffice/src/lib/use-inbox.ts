"use client";

// GET /api/inbox, shared by the rail's count, Chats and an agent's room: SWR
// keeps it to one request between them.
import { useFetch } from "@/lib/use-fetch";
import type { InboxResponse } from "@/lib/inbox/types";

export const useInbox = () => useFetch<InboxResponse>("/api/inbox", { refreshInterval: 120_000, revalidateOnFocus: true });
