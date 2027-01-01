/**
 * Who sent a WhatsApp message. Meta leaves out the phone number (`from`) when
 * the person uses a WhatsApp username and we have had no contact by number in
 * the last 30 days; only `from_user_id` is always there. Each user ID belongs
 * to one phone number: Meta makes a new ID when the number changes.
 */
import { isWhatsAppUserId, whatsAppAddress } from "@celsius/shared";
import { prisma } from "@/lib/prisma";

/** The phone digits when known, else the user ID, else null (nobody to answer). */
export async function resolveWhatsAppSender(msg: { from?: string; from_user_id?: string }): Promise<string | null> {
  const phone = whatsAppAddress(msg.from);
  const userId = isWhatsAppUserId(msg.from_user_id) ? msg.from_user_id!.trim() : null;
  if (phone) {
    if (userId && !isWhatsAppUserId(phone)) await moveChatToPhone(userId, phone);
    return phone;
  }
  if (!userId) return null;
  return (await phoneSeenWith(userId)) ?? userId;
}

/** A supplier, staff member or customer whose number we saw before with this user ID. */
async function phoneSeenWith(userId: string): Promise<string | null> {
  try {
    const seen = await prisma.whatsAppMessage.findFirst({
      where: {
        direction: "inbound",
        raw: { path: ["from_user_id"], equals: userId },
        fromNumber: { notIn: ["", userId] },
      },
      orderBy: { timestamp: "desc" },
      select: { fromNumber: true },
    });
    return seen?.fromNumber ?? null;
  } catch (e) {
    console.error("[whatsapp:identity] lookup failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** The number is showing now: keep the cart chat that began under the user ID as one chat. */
async function moveChatToPhone(userId: string, rawPhone: string): Promise<void> {
  try {
    const thread = await prisma.cartBookingThread.findUnique({ where: { phone: userId }, select: { id: true } });
    if (!thread) return;
    // Same key as the cart agent: "60" + the last 9 digits.
    const phone = rawPhone.length < 9 ? rawPhone : "60" + rawPhone.slice(-9);
    const taken = await prisma.cartBookingThread.findUnique({ where: { phone }, select: { id: true } });
    if (taken) return;
    await prisma.$transaction([
      prisma.cartBookingThread.update({ where: { id: thread.id }, data: { phone } }),
      prisma.cartBooking.updateMany({ where: { threadId: thread.id }, data: { phone } }),
      prisma.whatsAppMessage.updateMany({ where: { fromNumber: userId }, data: { fromNumber: phone } }),
      prisma.whatsAppMessage.updateMany({ where: { toNumber: userId }, data: { toNumber: phone } }),
    ]);
  } catch (e) {
    console.error("[whatsapp:identity] chat not moved to phone:", e instanceof Error ? e.message : e);
  }
}
