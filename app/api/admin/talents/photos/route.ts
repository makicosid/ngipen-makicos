import { NextRequest } from "next/server";
import sharp from "sharp";
import { randomUUID } from "crypto";
import {
  drainTalentAssetCleanup,
  getTalentSupabase,
  requireTalentAdmin,
  TALENT_BUCKET,
  talentJson,
} from "../../../../../lib/talent-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_IMAGE_BYTES + 128 * 1024;
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

async function readBoundedBody(request: NextRequest) {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const length = Number(contentLength);
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_REQUEST_BYTES) return null;
  }
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_REQUEST_BYTES) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function watermarkSvg(width: number, height: number) {
  const fontSize = Math.max(18, Math.round(Math.min(width, height) * 0.052));
  return Buffer.from(`<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle"
      fill="#ffffff" fill-opacity="0.18" stroke="#111111" stroke-opacity="0.07" stroke-width="1"
      paint-order="stroke" font-family="Arial,sans-serif" font-size="${fontSize}"
      font-weight="700" letter-spacing="2">MAKICOS TALENT</text>
  </svg>`);
}

export async function POST(request: NextRequest) {
  const uploadedPaths: string[] = [];
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    if (!(await requireTalentAdmin(request))) return talentJson({ error: "Sesi admin tidak valid." }, 401);
    if (!/^multipart\/form-data(?:;|$)/i.test(request.headers.get("content-type") || "")) {
      return talentJson({ error: "Format unggahan tidak valid." }, 400);
    }
    const body = await readBoundedBody(request);
    if (!body) return talentJson({ error: "Ukuran total unggahan maksimal 8 MB." }, 413);
    const contentType = request.headers.get("content-type") || "";
    const boundedRequest = new Request(request.url, {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: new Blob([body]),
    });
    const form = await boundedRequest.formData();
    const talentId = form.get("talent_id");
    const file = form.get("file");
    if (typeof talentId !== "string" || !/^[0-9a-f-]{36}$/i.test(talentId)) {
      return talentJson({ error: "ID talent tidak valid." }, 400);
    }
    if (!(file instanceof File) || file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
      return talentJson({ error: "Pilih gambar dengan ukuran maksimal 8 MB." }, 400);
    }
    if (!ALLOWED_TYPES.has(file.type)) return talentJson({ error: "Format gambar harus JPG, PNG, atau WebP." }, 400);
    const input = Buffer.from(await file.arrayBuffer());
    if (input.length !== file.size) return talentJson({ error: "File gambar tidak valid." }, 400);

    const image = sharp(input, { limitInputPixels: 40_000_000, failOn: "error" });
    const metadata = await image.metadata();
    const expectedFormat = file.type === "image/jpeg" ? "jpeg" : file.type === "image/png" ? "png" : "webp";
    if (metadata.format !== expectedFormat || !metadata.width || !metadata.height ||
        metadata.width < 200 || metadata.height < 200 ||
        metadata.width > 12000 || metadata.height > 12000 || (metadata.pages || 1) > 1) {
      return talentJson({ error: "Resolusi gambar tidak valid atau gambar animasi tidak didukung." }, 400);
    }

    const supabase = getTalentSupabase();
    const { data: talent, error: talentError } = await supabase.from("talents")
      .select("id").eq("id", talentId).maybeSingle();
    if (talentError || !talent) return talentJson({ error: "Talent tidak ditemukan." }, 404);

    const replacePhotoId = form.get("replace_photo_id");
    let photoToReplace: {
      id: string; talent_id: string; sort_order: number; is_primary: boolean;
      original_storage_path: string; optimized_storage_path: string; thumbnail_storage_path: string;
    } | null = null;
    if (typeof replacePhotoId === "string" && replacePhotoId) {
      const { data, error } = await supabase.from("talent_photos")
        .select("id,talent_id,sort_order,is_primary,original_storage_path,optimized_storage_path,thumbnail_storage_path")
        .eq("id", replacePhotoId).eq("talent_id", talentId).maybeSingle();
      if (error) throw error;
      if (!data) return talentJson({ error: "Foto yang akan diganti tidak ditemukan." }, 404);
      photoToReplace = data;
    }

    const { data: existing, error: existingError } = await supabase.from("talent_photos")
      .select("id,sort_order").eq("talent_id", talentId).order("sort_order", { ascending: false }).limit(1);
    if (existingError) throw existingError;
    const sortOrder = photoToReplace?.sort_order ?? ((existing?.[0]?.sort_order || 0) + 1);
    if (!photoToReplace && sortOrder > 4) return talentJson({ error: "Maksimal 4 foto untuk setiap talent." }, 409);

    const id = randomUUID();
    const originalPath = `talents/${talentId}/original/${id}.${file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp"}`;
    const optimizedPath = `talents/${talentId}/preview/${id}.webp`;
    const thumbnailPath = `talents/${talentId}/thumb/${id}.webp`;

    const optimizedBase = await sharp(input, { limitInputPixels: 40_000_000, failOn: "error" })
      .rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true })
      .toBuffer({ resolveWithObject: true });
    const overlay = watermarkSvg(optimizedBase.info.width, optimizedBase.info.height);
    const optimized = await sharp(optimizedBase.data)
      .composite([{ input: overlay, blend: "over" }])
      .webp({ quality: 82, effort: 4 }).toBuffer();
    const thumbnailBase = await sharp(input, { limitInputPixels: 40_000_000, failOn: "error" })
      .rotate().resize({ width: 520, height: 520, fit: "inside", withoutEnlargement: true })
      .toBuffer({ resolveWithObject: true });
    const thumbnail = await sharp(thumbnailBase.data)
      .composite([{ input: watermarkSvg(thumbnailBase.info.width, thumbnailBase.info.height), blend: "over" }])
      .webp({ quality: 70, effort: 4 }).toBuffer();

    for (const [path, data, mime] of [
      [originalPath, input, file.type],
      [optimizedPath, optimized, "image/webp"],
      [thumbnailPath, thumbnail, "image/webp"],
    ] as const) {
      const { error } = await supabase.storage.from(TALENT_BUCKET).upload(path, data, {
        upsert: false, contentType: mime, cacheControl: "3600",
      });
      if (error) throw error;
      uploadedPaths.push(path);
    }

    const photoValues = {
      storage_bucket: TALENT_BUCKET,
      original_storage_path: originalPath,
      optimized_storage_path: optimizedPath,
      thumbnail_storage_path: thumbnailPath,
      original_mime_type: file.type,
      original_size_bytes: input.length,
      optimized_size_bytes: optimized.length,
      image_width: optimizedBase.info.width,
      image_height: optimizedBase.info.height,
    };
    let photo: { id: string; talent_id: string; sort_order: number; is_primary: boolean };
    if (photoToReplace) {
      const { data, error } = await supabase.from("talent_photos")
        .update(photoValues).eq("id", photoToReplace.id)
        .select("id,talent_id,sort_order,is_primary").single();
      if (error) throw error;
      photo = data;
      const oldPaths = [
        photoToReplace.original_storage_path,
        photoToReplace.optimized_storage_path,
        photoToReplace.thumbnail_storage_path,
      ].filter(Boolean);
      if (oldPaths.length) {
        const { error: queueError } = await supabase.from("talent_asset_cleanup")
          .upsert(oldPaths.map((storage_path) => ({ storage_bucket: TALENT_BUCKET, storage_path })),
            { onConflict: "storage_path", ignoreDuplicates: true });
        if (queueError) console.error("Failed to queue replaced talent photo assets:", queueError.message);
        else await drainTalentAssetCleanup().catch(() => undefined);
      }
    } else {
      const { data, error } = await supabase.from("talent_photos").insert({
        talent_id: talentId,
        sort_order: sortOrder,
        is_primary: sortOrder === 1,
        ...photoValues,
      }).select("id,talent_id,sort_order,is_primary").single();
      if (error) throw error;
      photo = data;
    }

    return talentJson({ success: true, photo }, photoToReplace ? 200 : 201);
  } catch (error) {
    console.error("Talent photo upload failed:", error);
    if (uploadedPaths.length) {
      const supabase = getTalentSupabase();
      const { error: queueError } = await supabase.from("talent_asset_cleanup")
        .upsert(uploadedPaths.map((storage_path) => ({
          storage_bucket: TALENT_BUCKET,
          storage_path,
        })), { onConflict: "storage_path", ignoreDuplicates: true });
      if (queueError) console.error("Failed to queue orphaned talent uploads:", queueError.message);
    }
    await drainTalentAssetCleanup().catch(() => undefined);
    return talentJson({ error: "Gagal memproses atau menyimpan foto talent." }, 500);
  }
}


export async function DELETE(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    if (!(await requireTalentAdmin(request))) return talentJson({ error: "Sesi admin tidak valid." }, 401);
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return talentJson({ error: "ID foto wajib diisi." }, 400);
    const supabase = getTalentSupabase();
    const { data: photo, error: lookupError } = await supabase.from("talent_photos")
      .select("id,talent_id").eq("id", id).maybeSingle();
    if (lookupError) throw lookupError;
    if (!photo) return talentJson({ error: "Foto tidak ditemukan." }, 404);
    const { error } = await supabase.from("talent_photos").delete().eq("id", id);
    if (error) throw error;
    const { data: remaining, error: remainingError } = await supabase.from("talent_photos")
      .select("id,sort_order").eq("talent_id", photo.talent_id).order("sort_order", { ascending: true });
    if (remainingError) throw remainingError;
    for (let index = 0; index < (remaining || []).length; index++) {
      const { error: updateError } = await supabase.from("talent_photos")
        .update({ sort_order: index + 1, is_primary: index === 0 })
        .eq("id", remaining![index].id);
      if (updateError) throw updateError;
    }
    await drainTalentAssetCleanup();
    return talentJson({ success: true });
  } catch (error) {
    console.error("Talent photo deletion failed:", error);
    return talentJson({ error: "Gagal menghapus foto talent." }, 500);
  }
}
