import { randomUUID } from "node:crypto";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Public images in Supabase Storage (replaced Cloudinary, Dec 2026).
 *
 * Supabase bills for on-the-fly resizing, so sizes are fixed at upload:
 *   - product photos: `full` (long edge ≤1280) and `thumb` (≤480) side by side
 *     at product-images/catalog/{product}/{version}/{full|thumb}.{jpg|png}.
 *     The apps ask for the thumb by swapping the file name, so both files must
 *     always exist and share an extension.
 *   - posters: one file (≤2048) at posters/uploads/{uuid}.{jpg|png}.
 *
 * Every upload gets a new path. Nothing is overwritten, so a CDN or phone
 * cache can never show the previous picture under the new link.
 */
export const PRODUCT_BUCKET = "product-images";
export const PRODUCT_PREFIX = "catalog";
export const POSTER_BUCKET = "posters";
export const POSTER_PREFIX = "uploads";

const FULL_EDGE = 1280;
const THUMB_EDGE = 480;
const POSTER_EDGE = 2048;
const ONE_YEAR_SECONDS = "31536000";

export type EncodedImage = {
  data: Buffer;
  ext: "jpg" | "png";
  contentType: "image/jpeg" | "image/png";
};

/**
 * Shrink to fit `maxEdge` (never upscales), honouring EXIF rotation. JPEG for
 * opaque images, PNG only where there is real transparency to keep.
 */
export async function encodeImage(input: Buffer, maxEdge: number): Promise<EncodedImage> {
  const { isOpaque } = await sharp(input).stats();
  const resized = sharp(input)
    .rotate()
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true });
  if (isOpaque) {
    const data = await resized.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    return { data, ext: "jpg", contentType: "image/jpeg" };
  }
  const data = await resized.png({ palette: true, quality: 90 }).toBuffer();
  return { data, ext: "png", contentType: "image/png" };
}

async function put(sb: SupabaseClient, bucket: string, path: string, img: EncodedImage) {
  const { error } = await sb.storage.from(bucket).upload(path, img.data, {
    contentType: img.contentType,
    cacheControl: ONE_YEAR_SECONDS,
    upsert: false,
  });
  if (error) throw new Error(`Image upload failed (${bucket}/${path}): ${error.message}`);
  return sb.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}

export async function storeProductImage(
  sb: SupabaseClient,
  input: Buffer,
  productId: string,
): Promise<string> {
  const slug = productId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 100) || "misc";
  const base = `${PRODUCT_PREFIX}/${slug}/${randomUUID()}`;
  const [full, thumb] = await Promise.all([
    encodeImage(input, FULL_EDGE),
    encodeImage(input, THUMB_EDGE),
  ]);
  // Thumb first: a returned `full` link always has its thumb behind it.
  await put(sb, PRODUCT_BUCKET, `${base}/thumb.${thumb.ext}`, thumb);
  return put(sb, PRODUCT_BUCKET, `${base}/full.${full.ext}`, full);
}

export async function storePosterImage(sb: SupabaseClient, input: Buffer): Promise<string> {
  const img = await encodeImage(input, POSTER_EDGE);
  return put(sb, POSTER_BUCKET, `${POSTER_PREFIX}/${randomUUID()}.${img.ext}`, img);
}
