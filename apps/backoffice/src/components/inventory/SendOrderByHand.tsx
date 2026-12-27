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
export function SendOrderByHand({
  orderId,
  phone,
  message,
  blockedReason,
  onSent,
}: {
  orderId: string;
  phone: string | null | undefined;
  message: string;
  /** Shown instead of the buttons, e.g. while there are unsaved changes. */
  blockedReason?: string;
  onSent: () => void;
}) {
  const [marking, setMarking] = useState(false);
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

  if (blockedReason) return <p className="text-[13px] text-text-2">{blockedReason}</p>;

  return (
    <div className="flex flex-wrap gap-2">
      {links.direct && (
        <a href={links.direct} target="_blank" rel="noopener noreferrer" className={plain}>
          <MessageCircle className="h-4 w-4" />Open in WhatsApp
        </a>
      )}
      <a href={links.picker} target="_blank" rel="noopener noreferrer" className={plain}>
        <Users className="h-4 w-4" />Pick the group
      </a>
      <button type="button" onClick={markSent} disabled={marking} className={`${btn} bg-ink text-on-ink hover:bg-ink-hover`}>
        {marking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Mark as sent
      </button>
    </div>
  );
}
