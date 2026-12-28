import { describe, expect, it, vi } from "vitest";
import { batchSummary, pagesWithoutPayment, runPaymentBatch } from "./batch-pop";

const pages = (n: number) => Array.from({ length: n }, (_, i) => ({ pageNumber: i + 1, amount: 100 + i }));
const nums = (ps: { pageNumber: number }[]) => ps.map((p) => p.pageNumber);

describe("runPaymentBatch", () => {
  it("handles every page in order", async () => {
    const seen: number[] = [];
    const out = await runPaymentBatch(pages(9), async (p) => void seen.push(p.pageNumber), { deadline: Infinity });
    expect(seen).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(nums(out.handled)).toEqual(seen);
    expect(out.failed).toEqual([]);
    expect(out.notReached).toEqual([]);
  });

  it("carries on after a page that throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await runPaymentBatch(
      pages(4),
      async (p) => {
        if (p.pageNumber === 2) throw new Error("boom");
      },
      { deadline: Infinity },
    );
    expect(nums(out.handled)).toEqual([1, 3, 4]);
    expect(nums(out.failed)).toEqual([2]);
  });

  it("stops at the deadline and reports the pages it never started", async () => {
    let clock = 0;
    const out = await runPaymentBatch(
      pages(9),
      async () => {
        clock += 8_000;
      },
      { deadline: 40_000, now: () => clock },
    );
    expect(nums(out.handled)).toEqual([1, 2, 3, 4, 5]);
    expect(nums(out.notReached)).toEqual([6, 7, 8, 9]);
  });
});

describe("pagesWithoutPayment", () => {
  it("lists pages no payment points at", () => {
    expect(pagesWithoutPayment([{ pageNumber: 1, amount: 1 }, { pageNumber: 3, amount: 1 }], 4)).toEqual([2, 4]);
  });
  it("stays quiet when page numbers are missing", () => {
    expect(pagesWithoutPayment([{ amount: 1 }, { pageNumber: 3, amount: 1 }], 4)).toEqual([]);
  });
});

describe("batchSummary", () => {
  it("is one line when everything was handled", () => {
    expect(batchSummary({ handled: pages(9), failed: [], notReached: [] })).toBe(
      "📄 Batch finished: 9 of 9 payments checked. Results are above.",
    );
  });
  it("names the pages that still need a person", () => {
    const [a, b, c] = pages(3);
    const text = batchSummary({ handled: [a], failed: [b], notReached: [c] }, [4]);
    expect(text).toContain("1 of 3 payments checked");
    expect(text).toContain("Page 2 — RM 101.00");
    expect(text).toContain("Page 3 — RM 102.00");
    expect(text).toContain("No payment read on page 4");
  });
});
