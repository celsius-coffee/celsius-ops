import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/pickup/supabase";
import { storePosterImage, storeProductImage } from "@/lib/image-storage";

// Server-side validation. Without these checks anyone could fill our
// storage with arbitrary uploads.
const MAX_BYTES = 8 * 1024 * 1024; // 8 MB
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

/**
 * POST /api/pickup/upload-image
 * Accepts multipart/form-data with a "file" field.
 * Shrinks the image and stores it in Supabase Storage (see lib/image-storage).
 * Auth required; image-only.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAuth(req);
  if (auth.error) return auth.error;

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const productId = (formData.get("productId") as string | null) ?? "misc";
  const kind = (formData.get("kind") as string | null) ?? "product";

  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: `File too large (max ${MAX_BYTES / 1024 / 1024} MB)` },
      { status: 413 },
    );
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json(
      { error: `Unsupported file type: ${file.type || "unknown"}` },
      { status: 415 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const supabase = getSupabaseAdmin();

  try {
    const url =
      kind === "poster"
        ? await storePosterImage(supabase, buffer)
        : await storeProductImage(supabase, buffer, productId);
    return NextResponse.json({ url });
  } catch (err) {
    console.error("[upload-image]", err);
    return NextResponse.json({ error: "Could not save this image" }, { status: 500 });
  }
}
