import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "crypto";

const BUCKET = "posters";
const ALLOWED_RATIOS = [3 / 4, 1, 4 / 5, 9 / 16];

export async function uploadEventPosterAssets(
  supabase: SupabaseClient<any, "public", "public", any, any>,
  input: Buffer,
  mimeType: string
) {
  let metadata;
  try {
    metadata = await sharp(input, {
      failOn: "error",
      limitInputPixels: 40_000_000,
    }).rotate().metadata();
  } catch {
    throw new Error("File poster tidak valid atau tidak dapat dibaca.");
  }

  if (
    !metadata.width ||
    !metadata.height ||
    !["jpeg", "png", "webp"].includes(metadata.format || "")
  ) {
    throw new Error("File poster tidak valid atau tidak dapat dibaca.");
  }

  const ratio = metadata.width / metadata.height;
  if (!ALLOWED_RATIOS.some((allowed) => Math.abs(ratio - allowed) <= 0.02)) {
    throw new Error("Rasio poster harus 3:4, 1:1, 4:5, atau 9:16.");
  }

  const [thumbnail, optimized] = await Promise.all([
    sharp(input, { failOn: "error", limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 480, height: 480, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 76, effort: 4 })
      .toBuffer(),
    sharp(input, { failOn: "error", limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer(),
  ]);

  const id = randomUUID();
  const extension = mimeType === "image/jpeg" ? "jpg" : mimeType === "image/png" ? "png" : "webp";
  const assets = [
    { path: `events/original/${id}.${extension}`, body: input, contentType: mimeType },
    { path: `events/thumbnail/${id}.webp`, body: thumbnail, contentType: "image/webp" },
    { path: `events/optimized/${id}.webp`, body: optimized, contentType: "image/webp" },
  ];
  const uploadedPaths: string[] = [];

  try {
    for (const asset of assets) {
      const { error } = await supabase.storage.from(BUCKET).upload(asset.path, asset.body, {
        upsert: false,
        cacheControl: "31536000",
        contentType: asset.contentType,
      });
      if (error) throw new Error("Gagal mengunggah poster event.");
      uploadedPaths.push(asset.path);
    }
  } catch (error) {
    if (uploadedPaths.length > 0) {
      const { error: cleanupError } = await supabase.storage.from(BUCKET).remove(uploadedPaths);
      if (cleanupError) console.error("Event poster partial cleanup error:", cleanupError);
    }
    throw error;
  }

  const publicUrl = (path: string) => supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  return {
    uploadedPaths,
    posterUrl: publicUrl(assets[0].path),
    thumbnailUrl: publicUrl(assets[1].path),
    optimizedUrl: publicUrl(assets[2].path),
  };
}
