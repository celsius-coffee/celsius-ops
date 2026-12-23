// Promotional SMS opt-out by WhatsApp. The apps tell customers to send STOP;
// this is what acts on it. Sets members.sms_opt_out, which every SMS loop and
// blast already respects. Login codes and order messages are not affected.
import { supabaseAdmin } from "@/lib/loyalty/supabase";
import { sendWhatsAppText } from "@/lib/whatsapp";

const STOP_WORDS = new Set(["stop", "unsubscribe", "berhenti"]);

/** True only when the whole message is a stop word, so "stop by at 3pm?" is not one. */
export function isPromoOptOut(text: string | null | undefined): boolean {
  return STOP_WORDS.has((text ?? "").trim().toLowerCase().replace(/[.!]+$/, ""));
}

/** Every form a Malaysian number is stored in ("+60…", "60…", "0…"). */
function storedForms(phone: string): string[] {
  const d = phone.replace(/\D/g, "");
  const local = d.startsWith("60") ? d.slice(2) : d.replace(/^0/, "");
  return [`+60${local}`, `60${local}`, `0${local}`];
}

/** Handles a STOP message. Returns true when the message was one and is dealt with. */
export async function handlePromoOptOut(from: string, text: string | null): Promise<boolean> {
  if (!isPromoOptOut(text)) return false;
  const { data, error } = await supabaseAdmin
    .from("members")
    .update({ sms_opt_out: true })
    .in("phone", storedForms(from))
    .select("id");
  if (error) throw new Error(`opt out: ${error.message}`);
  await sendWhatsAppText(
    from,
    data?.length
      ? "Done. You won't get promotional SMS from Celsius Coffee anymore. Login codes and order updates will still reach you."
      : "This number isn't on our promotional SMS list, so there's nothing to stop.",
  );
  return true;
}
