/**
 * Runs a batch payment PDF (one bank transfer per page) through the POP matcher.
 *
 * The Telegram webhook used to loop over the payments bare: when the function
 * hit its time limit, or one page threw, every later page was dropped and
 * nobody was told (26 Dec 2026: 9 pages in, 4 attached). Here one bad page
 * can't stop the rest, the loop stops itself before the time limit, and the
 * outcome names every page that still needs a person.
 */

export type BatchPayment = { pageNumber?: number | null; amount: number | null };

export type BatchOutcome<T> = {
  handled: T[];
  failed: T[];
  notReached: T[];
};

export async function runPaymentBatch<T extends BatchPayment>(
  payments: T[],
  handle: (payment: T) => Promise<void>,
  opts: { deadline: number; now?: () => number },
): Promise<BatchOutcome<T>> {
  const now = opts.now ?? Date.now;
  const outcome: BatchOutcome<T> = { handled: [], failed: [], notReached: [] };
  for (let i = 0; i < payments.length; i++) {
    if (now() >= opts.deadline) {
      outcome.notReached = payments.slice(i);
      break;
    }
    try {
      await handle(payments[i]);
      outcome.handled.push(payments[i]);
    } catch (err) {
      console.error(`[telegram] batch POP page ${payments[i].pageNumber ?? "?"} failed:`, err);
      outcome.failed.push(payments[i]);
    }
  }
  return outcome;
}

/** Pages of the PDF that no extracted payment points at. */
export function pagesWithoutPayment(payments: BatchPayment[], pageCount: number): number[] {
  // Without page numbers there is nothing to compare, so don't cry wolf.
  if (pageCount <= 1 || payments.some((p) => !p.pageNumber)) return [];
  const seen = new Set(payments.map((p) => p.pageNumber));
  return Array.from({ length: pageCount }, (_, i) => i + 1).filter((n) => !seen.has(n));
}

const describe = (p: BatchPayment) =>
  `• ${p.pageNumber ? `Page ${p.pageNumber}` : "Unknown page"} — ${p.amount != null ? `RM ${p.amount.toFixed(2)}` : "amount not read"}`;

/** Closing Telegram message for a batch. */
export function batchSummary(outcome: BatchOutcome<BatchPayment>, missingPages: number[] = []): string {
  const total = outcome.handled.length + outcome.failed.length + outcome.notReached.length;
  const lines = [`📄 Batch finished: ${outcome.handled.length} of ${total} payments checked. Results are above.`];
  if (outcome.failed.length > 0) {
    lines.push("", "⚠️ <b>Stopped on an error</b> — check the invoice in the backoffice first, it may be half done:", ...outcome.failed.map(describe));
  }
  if (outcome.notReached.length > 0) {
    lines.push("", "⚠️ <b>Ran out of time</b> — send these pages again as a separate PDF:", ...outcome.notReached.map(describe));
  }
  if (missingPages.length > 0) {
    lines.push("", `⚠️ No payment read on page ${missingPages.join(", ")}. If there is one, send that page again on its own.`);
  }
  return lines.join("\n");
}
