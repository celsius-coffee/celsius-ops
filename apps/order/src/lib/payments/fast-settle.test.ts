import { describe, expect, it } from "vitest";
import { FAST_PASS_OFFSETS_MS, runFastPasses } from "./fast-settle";

/** A clock that only moves when something sleeps or works. */
function fakeClock(start = 0) {
  let t = start;
  return {
    now: () => t,
    sleep: async (ms: number) => { t += ms; },
    advance: (ms: number) => { t += ms; },
  };
}

describe("runFastPasses", () => {
  it("checks at 15, 30 and 45 seconds, all inside the minute", async () => {
    const c = fakeClock();
    const at: number[] = [];
    await runFastPasses({ startedAt: 0, ...c, pass: async () => { at.push(c.now()); }, onError: () => {} });
    expect(at).toEqual([15_000, 30_000, 45_000]);
    expect(Math.max(...FAST_PASS_OFFSETS_MS)).toBeLessThan(60_000);
  });

  it("skips checks that a slow sweep has already run past", async () => {
    const c = fakeClock(32_000);
    const at: number[] = [];
    await runFastPasses({ startedAt: 0, ...c, pass: async () => { at.push(c.now()); }, onError: () => {} });
    expect(at).toEqual([45_000]);
  });

  it("does not stack up when a check itself is slow", async () => {
    const c = fakeClock();
    let n = 0;
    await runFastPasses({ startedAt: 0, ...c, pass: async () => { n += 1; c.advance(40_000); }, onError: () => {} });
    expect(n).toBe(1);
  });

  it("keeps going after a check fails, and reports it", async () => {
    const c = fakeClock();
    const errors: unknown[] = [];
    const ran = await runFastPasses({
      startedAt: 0, ...c,
      pass: async () => { throw new Error("db down"); },
      onError: (e) => errors.push(e),
    });
    expect(ran).toBe(3);
    expect(errors).toHaveLength(3);
  });
});
