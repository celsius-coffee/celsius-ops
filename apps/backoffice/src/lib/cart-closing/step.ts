/**
 * Single cart-closing step for the WhatsApp agent.
 * Greeting → form → quote sent → T&C / Pay → deposit paid.
 */
import { cartBookingBlocksNewQuote } from "@celsius/shared";
import type { CollectedCartDetails } from "./flow-inbound";

export type CartClosingStep = "greeting" | "form" | "quote_sent" | "terms_sent" | "deposit_paid";

export function cartClosingStep(opts: {
  collected: CollectedCartDetails & { firstReplySent?: boolean };
  bookingStatus?: string | null;
}): CartClosingStep {
  const status = opts.bookingStatus ?? "";
  if (cartBookingBlocksNewQuote(status) || status === "awaiting_balance") {
    return "deposit_paid";
  }
  if (opts.collected.termsSent === true) return "terms_sent";
  if (opts.collected.quoteSent === true) return "quote_sent";
  if (opts.collected.firstReplySent === true) return "form";
  return "greeting";
}

export function cartClosingStepLabel(step: CartClosingStep): string {
  if (step === "greeting") return "greeting: send the approved welcome with Get quotation";
  if (step === "form") return "form: wait for Get quotation, or resend the form if asked";
  if (step === "quote_sent") return "quote sent: answer, then bring them back to Proceed or Adjust";
  if (step === "terms_sent") return "T&C sent: answer, then bring them back to Pay deposit or Pay now";
  return "deposit paid: booking is locked; do not start a new quote";
}
