import { describe, it, expect } from "vitest";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { encodeImage, storePosterImage, storeProductImage } from "./image-storage";

const image = (width: number, height: number, alpha: number) =>
  sharp({ create: { width, height, channels: 4, background: { r: 90, g: 50, b: 20, alpha } } })
    .png()
    .toBuffer();

function fakeStorage() {
  const files = new Map<string, Buffer>();
  const sb = {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, data: Buffer) => {
          files.set(`${bucket}/${path}`, data);
          return { error: null };
        },
        getPublicUrl: (path: string) => ({
          data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/${bucket}/${path}` },
        }),
      }),
    },
  } as unknown as SupabaseClient;
  return { sb, files };
}

describe("encodeImage", () => {
  it("shrinks to the long edge and uses JPEG when nothing is transparent", async () => {
    const out = await encodeImage(await image(3000, 1500, 1), 1280);
    const meta = await sharp(out.data).metadata();
    expect([out.ext, meta.format, meta.width, meta.height]).toEqual(["jpg", "jpeg", 1280, 640]);
  });

  it("keeps transparency as PNG and never upscales", async () => {
    const out = await encodeImage(await image(100, 80, 0.5), 1280);
    const meta = await sharp(out.data).metadata();
    expect([out.ext, meta.width, meta.height, meta.hasAlpha]).toEqual(["png", 100, 80, true]);
  });
});

describe("storing images", () => {
  it("stores a thumb next to every full product image, with the same extension", async () => {
    const { sb, files } = fakeStorage();
    const url = await storeProductImage(sb, await image(2000, 2000, 1), "iced latte/../x");
    expect(url).toMatch(/\/product-images\/catalog\/iced_latte____x\/[0-9a-f-]+\/full\.jpg$/);
    const key = url.split("/public/")[1];
    expect([...files.keys()].sort()).toEqual([key, key.replace("full.", "thumb.")].sort());
  });

  it("gives each poster its own path", async () => {
    const { sb } = fakeStorage();
    const input = await image(500, 900, 1);
    expect(await storePosterImage(sb, input)).not.toBe(await storePosterImage(sb, input));
  });
});
