/**
 * Extra "has it been paid?" checks between two runs of the reconcile-pending
 * cron.
 *
 * Vercel crons run at most once a minute, and since 9 Dec 2026 about a third of
 * Revenue Monster orders were settled by that cron: neither RM's callback nor
 * the customer's order page got there first. The kitchen docket only prints on
 * settlement, so those tickets waited for the next minute. Each cron run now
 * repeats a small, settle-only check in the gaps.
 *
 * Dependency-free so the root vitest run can load it.
 */

/** When to check again, measured from the start of the cron run. */
export const FAST_PASS_OFFSETS_MS: readonly number[] = [15_000, 30_000, 45_000];

/** Leave a checkout this long before asking the gateway about it. */
export const FAST_PASS_MIN_AGE_MS = 10_000;

/** Older orders are left to the once-a-minute sweep. */
export const FAST_PASS_MAX_AGE_MS = 15 * 60_000;

/**
 * Run `pass` at each offset. An offset that has already gone by (a slow sweep,
 * or a slow earlier pass) is skipped, so passes never pile up into the next
 * cron run. A pass that throws is reported and does not stop the later ones.
 */
export async function runFastPasses(opts: {
  startedAt: number;
  pass: () => Promise<void>;
  onError: (err: unknown) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  offsetsMs?: readonly number[];
}): Promise<number> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let ran = 0;
  for (const offset of opts.offsetsMs ?? FAST_PASS_OFFSETS_MS) {
    const wait = opts.startedAt + offset - now();
    if (wait < 0) continue;
    await sleep(wait);
    try {
      await opts.pass();
    } catch (err) {
      opts.onError(err);
    }
    ran += 1;
  }
  return ran;
}
