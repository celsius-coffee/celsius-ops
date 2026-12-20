/**
 * Locked coffee-cart / catering prices for the WhatsApp closing agent.
 * Deposit is a flat RM 100. There is no RM 200 option.
 */

export const CART_DEPOSIT_RM = 100;
export const CART_EVENT_CHARGE_RM = 300;
export const CART_13OZ_PER_CUP_RM = 11.8;

export type CartCupSize = "7oz" | "13oz";

export interface CartQuote {
  cupSize: CartCupSize;
  cups: number;
  perCupRm: number;
  drinksRm: number;
  eventChargeRm: number;
  totalRm: number;
  depositRm: number;
}

export function sevenOzRate(cups: number): number {
  if (cups >= 300) return 5.9;
  if (cups >= 200) return 6.9;
  return 7.9;
}

export function quoteCartBooking(cupSize: CartCupSize, cups: number): CartQuote {
  const qty = Math.max(1, Math.round(cups));
  const perCupRm = cupSize === "13oz" ? CART_13OZ_PER_CUP_RM : sevenOzRate(qty);
  const drinksRm = roundMoney(perCupRm * qty);
  const eventChargeRm = CART_EVENT_CHARGE_RM;
  return {
    cupSize,
    cups: qty,
    perCupRm,
    drinksRm,
    eventChargeRm,
    totalRm: roundMoney(drinksRm + eventChargeRm),
    depositRm: CART_DEPOSIT_RM,
  };
}

export function formatCartQuote(quote: CartQuote): string {
  const size = quote.cupSize === "13oz" ? "13 oz" : "7 oz";
  return [
    `${quote.cups} cups (${size}) at RM ${quote.perCupRm.toFixed(2)}/cup = RM ${quote.drinksRm.toFixed(2)}`,
    `Event charge RM ${quote.eventChargeRm.toFixed(2)}`,
    `Total RM ${quote.totalRm.toFixed(2)}`,
    `Deposit to lock the booking: RM ${quote.depositRm.toFixed(2)}`,
  ].join("\n");
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}
