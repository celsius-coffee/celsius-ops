"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, MessageCircle, Send, Users } from "lucide-react";
import { orderWhatsAppLinks } from "@/lib/inventory/order-message";

/**
 * The hand-off for an approved order: open WhatsApp with the order written
 * (the supplier's own chat, or the picker for a group), press Send there, then
 * say it was sent. Opening WhatsApp alone never marks the order as sent.
 */
/** The supplier's WhatsApp group on 019-785 1512: whether that phone sends, and where this order's message is. */
export type SupplierGroup = { name: string; on: boolean; status: string | null };

export function SendOrderByHand({
  orderId,
  phone,
  group,
  message,
  blockedReason,
  onSent,
}: {
  orderId: string;
  phone: string | null | undefined;
  group?: SupplierGroup | null;
  message: string;
  /** Shown instead of the buttons, e.g. while there are unsaved changes. */
  blockedReason?: string;
  onSent: () => void;
}) {
  const [marking, setMarking] = useState(false);
  const [queued, setQueued] = useState(false);
  const links = orderWhatsAppLinks(phone, message);
  const btn = "inline-flex h-9 items-center gap-1.5 rounded-ctl px-3 text-[13px] font-medium disabled:opacity-50";
  const plain = `${btn} border border-line bg-surface text-text hover:bg-sunken`;

  const markSent = async () => {
    setMarking(true);
    try {
      const res = await fetch(`/api/inventory/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "AWAITING_DELIVERY", sentByHand: true }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        toast.error(json?.error || "Could not mark the order as sent. Try again.");
        return;
      }
      toast.success("Order marked as sent");
      onSent();
    } catch {
      toast.error("Network error. The order is not marked as sent yet.");
    } finally {
      setMarking(false);
    }
  };

  const sendToGroup = async () => {
    if (!group || !window.confirm(`Send this order to "${group.name}" from 019-785 1512?\n\n${message}`)) return;
    setMarking(true);
    try {
      const res = await fetch("/api/inventory/supplier-outbox", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, text: message }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(json?.error || "Could not send the order. Try again."); return; }
      setQueued(true);
      toast.success("Approved. The procurement phone sends it.");
    } catch {
      toast.error("Network error. Refresh to see if the order is waiting to send.");
    } finally {
      setMarking(false);
    }
  };

  if (blockedReason) return <p className="text-[13px] text-text-2">{blockedReason}</p>;

  const where = queued ? "QUEUED" : group?.status;
  if (group && where && where !== "FAILED") {
    return (
      <p className="text-[13px] text-text-2">
        {where === "QUEUED" ? `Waiting for the procurement phone to send it to "${group.name}". It is marked as sent once it goes.`
          : where === "SENDING" ? `The procurement phone is sending it to "${group.name}". If this stays, check the group before sending it again.`
          : `Sent to "${group.name}".`}
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {group?.status === "FAILED" && <p className="w-full text-[13px] text-danger-text">The procurement phone could not send it. Check the group, then send it again.</p>}
      {group?.on && (
        <button type="button" onClick={sendToGroup} disabled={marking} className={plain}>
          <Users className="h-4 w-4" />Send to {group.name}
        </button>
      )}
      {links.direct && (
        <a href={links.direct} target="_blank" rel="noopener noreferrer" className={plain}>
          <MessageCircle className="h-4 w-4" />Open in WhatsApp
        </a>
      )}
      <a href={links.picker} target="_blank" rel="noopener noreferrer" className={plain}>
        <Users className="h-4 w-4" />Pick the group{group ? `: ${group.name}` : ""}
      </a>
      <button type="button" onClick={markSent} disabled={marking} className={`${btn} bg-ink text-on-ink hover:bg-ink-hover`}>
        {marking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Mark as sent
      </button>
    </div>
  );
}
