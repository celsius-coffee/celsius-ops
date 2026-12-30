// Hard checks every card can share (charter principle 3: a card that fails its job's checks is held, never offered as
// ready). A job's own verify adds what ties its card to its records.
import type { Proposal } from "./proposal";

/** A number written into a card's words that is not a number: a broken sum or a missing field. */
export function cleanText(p: Proposal): string[] {
  const words = [p.title, p.summary, ...(p.facts ?? [])].join(" ");
  return /\b(NaN|undefined|Infinity|null)\b/.test(words) ? ["a number on the card is not a number (NaN, undefined, Infinity or null in its words)"] : [];
}

export const isAmount = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
