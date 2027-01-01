"use client";

import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Send, Loader2, RefreshCw, Clock, Bot, UserRound } from "lucide-react";
import { useFetch } from "@/lib/use-fetch";

type Thread = {
  phone: string;
  contact: string;
  customerName: string | null;
  aiPaused: boolean;
  status: string;
  testMode?: boolean;
  needsHuman?: { reason: string; at: string } | null;
  lastBody: string;
  lastDirection: "IN" | "OUT";
  lastAt: string;
  windowOpen: boolean;
  bookingStatus: string | null;
};

type ThreadDetail = {
  phone: string;
  contact: string;
  customerName: string | null;
  aiPaused: boolean;
  status: string;
  testMode?: boolean;
  needsHuman?: { reason: string; at: string } | null;
  windowOpen: boolean;
  bookings: Array<{
    id: string;
    status: string;
    eventDate: string | null;
    location: string | null;
    cups: number | null;
    depositRm: number;
    paymentType?: string | null;
    amountDueNowRm?: number | null;
    amountPaidRm?: number | null;
    invoiceNumber?: string | null;
    remainingBalanceRm?: number | null;
    totalRm?: number | null;
  }>;
  messages: Array<{
    id: string;
    direction: "IN" | "OUT";
    body: string;
    status: string | null;
    sentAt: string;
    agent: boolean;
  }>;
};

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function CartInboxPage() {
  const { data, isLoading, mutate: mutateList } = useFetch<{ threads: Thread[]; error?: string }>(
    "/api/cart-inbox",
  );
  const threads = useMemo(() => data?.threads ?? [], [data?.threads]);
  const [selected, setSelected] = useState<string | null>(null);
  const { data: detail, isLoading: detailLoading, mutate: mutateThread } = useFetch<ThreadDetail>(
    selected ? `/api/cart-inbox/${encodeURIComponent(selected)}` : null,
  );
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");

  useEffect(() => {
    if (!selected && threads.length) setSelected(threads[0].phone);
  }, [threads, selected]);

  useEffect(() => {
    const id = setInterval(() => {
      mutateList();
      if (selected) mutateThread();
    }, 15000);
    return () => clearInterval(id);
  }, [selected, mutateList, mutateThread]);

  const send = async () => {
    const value = text.trim();
    if (!selected || !value) return;
    setSending(true);
    setSendError("");
    try {
      const res = await fetch(`/api/cart-inbox/${encodeURIComponent(selected)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: value }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setSendError(j.message || j.error || "Failed to send");
      else {
        setText("");
        await mutateThread();
        await mutateList();
      }
    } catch {
      setSendError("Network error");
    } finally {
      setSending(false);
    }
  };

  const toggleAi = async (aiPaused: boolean) => {
    if (!selected) return;
    await fetch(`/api/cart-inbox/${encodeURIComponent(selected)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ aiPaused }),
    });
    await mutateThread();
    await mutateList();
  };

  return (
    <div className="px-4 pt-6 pb-10 md:px-8">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-text">Cart enquiries</h1>
          <p className="mt-0.5 text-sm text-text-2">
            Customer coffee cart and catering chats on +60 11-5459 5369. Reply here to pause the AI.
          </p>
        </div>
        <button
          onClick={() => {
            mutateList();
            if (selected) mutateThread();
          }}
          className="flex items-center gap-1 text-xs text-text-3 hover:text-text"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {data?.error && (
        <div className="mb-3 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn-text">{data.error}</div>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[320px_1fr]">
        <Card className="h-[calc(100vh-14rem)] overflow-y-auto">
          {isLoading ? (
            <div className="p-6 text-center text-text-3">
              <Loader2 className="mx-auto h-5 w-5 animate-spin" />
            </div>
          ) : threads.length === 0 ? (
            <div className="p-6 text-center text-sm text-text-3">
              No cart conversations yet. They appear when a customer messages the WhatsApp number.
            </div>
          ) : (
            <ul className="divide-y">
              {threads.map((t) => (
                <li key={t.phone}>
                  <button
                    onClick={() => setSelected(t.phone)}
                    className={
                      "w-full px-3 py-2.5 text-left transition " +
                      (t.phone === selected ? "bg-brand-offwhite" : "hover:bg-sunken")
                    }
                  >
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-text">
                        {t.customerName || t.contact}
                      </span>
                      <span className="ml-auto shrink-0 text-[10px] text-text-3">{fmtTime(t.lastAt)}</span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-text-3">
                      {t.lastDirection === "OUT" ? "You: " : ""}
                      {t.lastBody}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {t.aiPaused ? (
                        <Badge variant="secondary" className="text-[10px]">
                          Human
                        </Badge>
                      ) : (
                        <Badge className="bg-info-soft text-[10px] text-info-text">AI on</Badge>
                      )}
                      {t.needsHuman && (
                        <Badge className="bg-warn-soft text-[10px] text-warn-text">Needs reply</Badge>
                      )}
                      {t.testMode && (
                        <Badge variant="secondary" className="text-[10px]">
                          TEST
                        </Badge>
                      )}
                      {t.bookingStatus && (
                        <Badge variant="secondary" className="text-[10px]">
                          {t.bookingStatus}
                        </Badge>
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="flex h-[calc(100vh-14rem)] flex-col">
          {!selected ? (
            <div className="flex flex-1 items-center justify-center text-sm text-text-3">
              Select a conversation
            </div>
          ) : detailLoading && !detail ? (
            <div className="flex flex-1 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-text-3" />
            </div>
          ) : !detail ? (
            <div className="flex flex-1 items-center justify-center text-sm text-text-3">No messages</div>
          ) : (
            <>
              <div className="flex items-center gap-2 border-b px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-text">
                    {detail.customerName || detail.contact}
                  </div>
                  <div className="text-[11px] text-text-3">
                    {detail.contact}
                    {detail.testMode ? " · TEST" : ""}
                  </div>
                </div>
                <div className="ml-auto flex items-center gap-2">
                  {detail.aiPaused ? (
                    <Button variant="outline" size="sm" onClick={() => toggleAi(false)}>
                      <Bot className="mr-1 h-3.5 w-3.5" /> Resume AI
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" onClick={() => toggleAi(true)}>
                      <UserRound className="mr-1 h-3.5 w-3.5" /> Pause AI
                    </Button>
                  )}
                </div>
              </div>

              {detail.needsHuman && (
                <div className="border-b bg-warn-soft px-4 py-2 text-xs text-warn-text">
                  Needs your reply since {fmtTime(detail.needsHuman.at)}. {detail.needsHuman.reason}
                </div>
              )}

              {detail.bookings[0] && (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-4 py-2 text-xs text-text-2">
                  <span>
                    Booking {detail.bookings[0].status}
                    {detail.bookings[0].eventDate ? ` · ${detail.bookings[0].eventDate}` : ""}
                    {detail.bookings[0].location ? ` · ${detail.bookings[0].location}` : ""}
                    {detail.bookings[0].cups ? ` · ${detail.bookings[0].cups} cups` : ""}
                    {detail.bookings[0].paymentType === "full_payment"
                      ? ` · full payment RM ${detail.bookings[0].amountDueNowRm ?? detail.bookings[0].totalRm ?? ""}`
                      : ` · deposit RM ${detail.bookings[0].depositRm}`}
                    {detail.bookings[0].remainingBalanceRm
                      ? ` · balance RM ${detail.bookings[0].remainingBalanceRm}`
                      : ""}
                    {detail.bookings[0].invoiceNumber ? ` · ${detail.bookings[0].invoiceNumber}` : ""}
                  </span>
                  <a
                    className="text-brand underline"
                    href={`/api/cart-inbox/invoice/${encodeURIComponent(detail.bookings[0].id)}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Download invoice PDF
                  </a>
                </div>
              )}

              <div className="flex-1 space-y-2 overflow-y-auto bg-brand-offwhite/40 p-4">
                {detail.messages.map((m) => {
                  const out = m.direction === "OUT";
                  return (
                    <div key={m.id} className={"flex " + (out ? "justify-end" : "justify-start")}>
                      <div
                        className={
                          "max-w-[78%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm " +
                          (out ? "bg-ink text-on-ink" : "border bg-surface text-text")
                        }
                      >
                        {m.body}
                        <div className={"mt-1 text-[10px] " + (out ? "text-white/70" : "text-text-3")}>
                          {fmtTime(m.sentAt)}
                          {out && m.agent ? " · AI" : ""}
                          {out && m.status ? ` · ${m.status}` : ""}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t p-3">
                {detail.windowOpen ? (
                  <div className="flex items-center gap-2">
                    <Input
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          send();
                        }
                      }}
                      placeholder="Reply as Celsius. This pauses AI for this chat."
                      disabled={sending}
                    />
                    <Button onClick={send} disabled={sending || !text.trim()} className="bg-ink hover:bg-ink-hover">
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn-text">
                    <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Outside the 24-hour reply window. The customer needs to message again before a
                      free-form reply can go out.
                    </span>
                  </div>
                )}
                {sendError && <div className="mt-1 text-xs text-danger-text">{sendError}</div>}
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
