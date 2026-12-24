import { describe, it, expect } from "vitest";
import {
  partitionOrphans,
  selectDeletableOrphans,
  referencesLookSafe,
  type PosterAsset,
} from "./poster-assets";

const asset = (path: string, extra: Partial<PosterAsset> = {}): PosterAsset => ({
  path,
  bytes: 1000,
  createdAt: null,
  ...extra,
});

describe("partitionOrphans", () => {
  it("treats an asset as referenced when its path appears in any URL", () => {
    const assets = [
      asset("uploads/aaa"),
      asset("uploads/bbb"),
    ];
    const refs = [
      "https://x.supabase.co/storage/v1/object/public/posters/uploads/aaa.jpg",
    ];
    const { referenced, orphans } = partitionOrphans(assets, refs);
    expect(referenced.map((a) => a.path)).toEqual(["uploads/aaa"]);
    expect(orphans.map((a) => a.path)).toEqual(["uploads/bbb"]);
  });

  it("matches despite cache-bust query strings", () => {
    const assets = [asset("uploads/ccc")];
    const refs = [
      "https://x.supabase.co/storage/v1/object/public/posters/uploads/ccc.jpg?b=171717",
    ];
    expect(partitionOrphans(assets, refs).orphans).toHaveLength(0);
  });

  it("counts an asset referenced only via composer_state.bgUrl / original_bg_url", () => {
    // loadReferencedUrls flattens all three fields into the URL list; here
    // we just prove a non-image_url reference still protects the asset.
    const assets = [asset("uploads/ddd")];
    const refs = ["https://x.supabase.co/storage/v1/object/public/posters/uploads/ddd"];
    expect(partitionOrphans(assets, refs).orphans).toHaveLength(0);
  });

  it("flags assets referenced by nothing", () => {
    const assets = [asset("uploads/eee")];
    expect(partitionOrphans(assets, []).orphans).toHaveLength(1);
  });
});

describe("selectDeletableOrphans", () => {
  const now = Date.parse("2026-06-20T00:00:00Z");
  const graceMs = 7 * 86_400_000;

  it("keeps (does not delete) orphans inside the grace window", () => {
    const fresh = asset("uploads/new", {
      createdAt: "2026-06-19T00:00:00Z", // 1 day old
    });
    expect(selectDeletableOrphans([fresh], graceMs, now)).toHaveLength(0);
  });

  it("deletes orphans older than the grace window", () => {
    const old = asset("uploads/old", {
      createdAt: "2026-06-01T00:00:00Z", // ~19 days old
    });
    expect(selectDeletableOrphans([old], graceMs, now)).toHaveLength(1);
  });

  it("never deletes an orphan with unknown or unparseable age", () => {
    const noDate = asset("uploads/x", { createdAt: null });
    const badDate = asset("uploads/y", { createdAt: "not-a-date" });
    expect(selectDeletableOrphans([noDate, badDate], graceMs, now)).toHaveLength(0);
  });
});

describe("referencesLookSafe", () => {
  it("flags the catastrophic case: assets exist but zero references loaded", () => {
    expect(referencesLookSafe(42, 0)).toBe(false);
  });

  it("allows a normal run with references present", () => {
    expect(referencesLookSafe(42, 10)).toBe(true);
  });

  it("allows an empty bucket (nothing to delete anyway)", () => {
    expect(referencesLookSafe(0, 0)).toBe(true);
  });
});
