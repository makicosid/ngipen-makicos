import { NextRequest } from "next/server";
import {
  drainTalentAssetCleanup,
  getTalentSupabase,
  requireTalentAdmin,
  signTalentPath,
  talentJson,
} from "../../../../lib/talent-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const validText = (value: unknown, max: number) =>
  typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;

export async function GET(request: NextRequest) {
  try {
    if (!(await requireTalentAdmin(request))) return talentJson({ error: "Sesi admin tidak valid." }, 401);
    await drainTalentAssetCleanup();
    const supabase = getTalentSupabase();
    const { data: talents, error } = await supabase.from("talents")
      .select("id,name,age,region,talent_type,role,is_active,created_at,updated_at")
      .order("created_at", { ascending: false });
    if (error) throw error;
    const ids = (talents || []).map((item) => item.id);
    const [{ data: photos, error: photoError }, { data: bookings, error: bookingError }] = ids.length
      ? await Promise.all([
          supabase.from("talent_photos")
            .select("id,talent_id,sort_order,is_primary,optimized_storage_path,thumbnail_storage_path,original_size_bytes,optimized_size_bytes,image_width,image_height")
            .in("talent_id", ids).order("sort_order", { ascending: true }),
          supabase.from("talent_bookings")
            .select("id,talent_id,booking_date,status")
            .in("talent_id", ids).gte("booking_date", new Date().toISOString().slice(0, 10))
            .order("booking_date", { ascending: true }),
        ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (photoError || bookingError) throw photoError || bookingError;
    const safePhotos = await Promise.all((photos || []).map(async (photo) => ({
      id: photo.id,
      talent_id: photo.talent_id,
      sort_order: photo.sort_order,
      is_primary: photo.is_primary,
      preview_url: await signTalentPath(photo.optimized_storage_path, 600),
      thumbnail_url: await signTalentPath(photo.thumbnail_storage_path, 600),
      original_size_bytes: photo.original_size_bytes,
      optimized_size_bytes: photo.optimized_size_bytes,
      image_width: photo.image_width,
      image_height: photo.image_height,
    })));
    const enrichedTalents = (talents || []).map((talent) => ({
      ...talent,
      photos: safePhotos.filter((photo) => photo.talent_id === talent.id),
      bookings: (bookings || [])
        .filter((booking) => booking.talent_id === talent.id)
        .map((booking) => ({ date: booking.booking_date, status: booking.status })),
    }));
    return talentJson({ success: true, talents: enrichedTalents });
  } catch (error) {
    console.error("Admin talent list failed:", error);
    return talentJson({ error: "Gagal memuat data talent." }, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    if (!(await requireTalentAdmin(request))) return talentJson({ error: "Sesi admin tidak valid." }, 401);
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        (body.is_active !== undefined && typeof body.is_active !== "boolean") ||
        !validText(body.name, 120) || !validText(body.region, 150) ||
        !["COSPLAY", "EVENT"].includes(body.talent_type) ||
        !validText(body.role, 120) ||
        !Number.isInteger(body.age) || body.age < 1 || body.age > 120) {
      return talentJson({ error: "Data talent tidak valid. Periksa nama, usia, wilayah, tipe, dan role." }, 400);
    }
    const supabase = getTalentSupabase();
    const { data, error } = await supabase.from("talents").insert({
      name: body.name.trim(),
      age: body.age,
      region: body.region.trim(),
      talent_type: body.talent_type,
      role: body.role.trim(),
      is_active: body.is_active !== false,
    }).select("id,name,age,region,talent_type,role,is_active,created_at,updated_at").single();
    if (error) throw error;
    return talentJson({ success: true, talent: data }, 201);
  } catch (error) {
    console.error("Create talent failed:", error);
    return talentJson({ error: "Gagal menambahkan talent." }, 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    if (!(await requireTalentAdmin(request))) return talentJson({ error: "Sesi admin tidak valid." }, 401);
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.id !== "string" || !body.id) return talentJson({ error: "ID talent tidak valid." }, 400);
    const updates: Record<string, unknown> = {};
    if (body.name !== undefined) {
      if (!validText(body.name, 120)) return talentJson({ error: "Nama talent tidak valid." }, 400);
      updates.name = body.name.trim();
    }
    if (body.age !== undefined) {
      if (!Number.isInteger(body.age) || body.age < 1 || body.age > 120) return talentJson({ error: "Usia tidak valid." }, 400);
      updates.age = body.age;
    }
    if (body.region !== undefined) {
      if (!validText(body.region, 150)) return talentJson({ error: "Wilayah tidak valid." }, 400);
      updates.region = body.region.trim();
    }
    if (body.talent_type !== undefined) {
      if (!["COSPLAY", "EVENT"].includes(body.talent_type)) return talentJson({ error: "Tipe talent tidak valid." }, 400);
      updates.talent_type = body.talent_type;
    }
    if (body.role !== undefined) {
      if (!validText(body.role, 120)) return talentJson({ error: "Role tidak valid." }, 400);
      updates.role = body.role.trim();
    }
    if (body.is_active !== undefined) {
      if (typeof body.is_active !== "boolean") return talentJson({ error: "Status talent tidak valid." }, 400);
      updates.is_active = body.is_active;
    }
    if (!Object.keys(updates).length) return talentJson({ error: "Tidak ada perubahan yang dikirim." }, 400);
    const supabase = getTalentSupabase();
    const { data, error } = await supabase.from("talents").update(updates).eq("id", body.id)
      .select("id,name,age,region,talent_type,role,is_active,created_at,updated_at").maybeSingle();
    if (error) throw error;
    if (!data) return talentJson({ error: "Talent tidak ditemukan." }, 404);
    return talentJson({ success: true, talent: data });
  } catch (error) {
    console.error("Update talent failed:", error);
    return talentJson({ error: "Gagal memperbarui talent." }, 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    if (!(await requireTalentAdmin(request))) return talentJson({ error: "Sesi admin tidak valid." }, 401);
    const id = request.nextUrl.searchParams.get("id");
    if (!id) return talentJson({ error: "ID talent wajib diisi." }, 400);
    const supabase = getTalentSupabase();
    const { data: existing, error: lookupError } = await supabase.from("talents")
      .select("id").eq("id", id).maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing) return talentJson({ error: "Talent tidak ditemukan." }, 404);

    // Capture every asset path before the FK cascade removes the photo rows.
    // Cleanup is queued only after the talent deletion is confirmed.
    const { data: photos, error: photosError } = await supabase.from("talent_photos")
      .select("original_storage_path,optimized_storage_path,thumbnail_storage_path")
      .eq("talent_id", id);
    if (photosError) throw photosError;

    const { data: deleted, error: deleteError } = await supabase.from("talents")
      .delete().eq("id", id).select("id").maybeSingle();
    if (deleteError) throw deleteError;
    if (!deleted) return talentJson({ error: "Talent tidak berhasil dihapus. Data masih tersedia." }, 409);

    // Verify against the source table; public catalog reads this same table.
    const { data: remaining, error: verifyError } = await supabase.from("talents")
      .select("id").eq("id", id).maybeSingle();
    if (verifyError) throw verifyError;
    if (remaining) return talentJson({ error: "Penghapusan belum terverifikasi." }, 500);

    const storagePaths = Array.from(new Set((photos || []).flatMap((photo) => [
      photo.original_storage_path,
      photo.optimized_storage_path,
      photo.thumbnail_storage_path,
    ]).filter((path): path is string => typeof path === "string" && path.length > 0)));

    if (storagePaths.length) {
      const { error: queueError } = await supabase.from("talent_asset_cleanup")
        .upsert(storagePaths.map((storage_path) => ({
          storage_bucket: "talent-assets",
          storage_path,
        })), { onConflict: "storage_path", ignoreDuplicates: true });
      if (queueError) {
        console.error("Failed to queue deleted talent assets:", queueError.message);
        return talentJson({
          success: true,
          warning: "Profil talent sudah dihapus, tetapi pembersihan file foto tertunda.",
          cleanupPending: true,
        });
      }
    }

    await drainTalentAssetCleanup();
    return talentJson({ success: true, deletedId: id, cleanupPending: false });
  } catch (error) {
    console.error("Delete talent failed:", error);
    return talentJson({ error: "Gagal menghapus talent." }, 500);
  }
}
