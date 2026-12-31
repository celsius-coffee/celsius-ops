import { isWhatsAppUserId, phoneTypedInMessage } from "@celsius/shared";
import { prisma } from "@/lib/prisma";

/**
 * The phone number a customer typed in their enquiry, for a person whose
 * number WhatsApp does not show. For the team to read only: nobody has checked
 * it, so the agent never sends to it.
 */
export async function typedPhoneFor(address: string): Promise<string | null> {
  if (!isWhatsAppUserId(address)) return null;
  const rows = await prisma.whatsAppMessage.findMany({
    where: { direction: "inbound", fromNumber: address, body: { contains: "Phone:", mode: "insensitive" } },
    orderBy: { timestamp: "desc" },
    take: 5,
    select: { body: true },
  });
  for (const row of rows) {
    const phone = phoneTypedInMessage(row.body);
    if (phone) return phone;
  }
  return null;
}
