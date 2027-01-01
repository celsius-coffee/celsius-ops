import { isWhatsAppUserId } from "@celsius/shared";
import { prisma } from "@/lib/prisma";

const WINDOW_MS = 24 * 60 * 60 * 1000;

export function digitsOnly(s: string): string {
  return (s || "").replace(/[^0-9]/g, "");
}

/** One key per customer: "60" + 9 digits, or their WhatsApp user ID when no number is shown. */
export function canonicalPhone(raw: string): string {
  if (isWhatsAppUserId(raw)) return raw.trim();
  const d = digitsOnly(raw);
  return d.length < 9 ? d : "60" + d.slice(-9);
}

export async function isCartWindowOpen(phoneRaw: string, now = new Date()): Promise<boolean> {
  const tail = canonicalPhone(phoneRaw).slice(-9);
  const lastInbound = await prisma.whatsAppMessage.findFirst({
    where: { direction: "inbound", fromNumber: { endsWith: tail } },
    orderBy: { timestamp: "desc" },
    select: { timestamp: true },
  });
  return !!lastInbound && now.getTime() - lastInbound.timestamp.getTime() < WINDOW_MS;
}
