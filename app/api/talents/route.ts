import { NextRequest } from "next/server";
import {
  getTalentSupabase,
  requireTalentAdmin,
  signTalentPath,
  talentJson,
  TALENT_BUCKET,
} from "../../../lib/talent-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TALENT_FIELDS = "id,name,age,region,talent_type,role,is_active,views_count,likes_count,created_at,updated_at";
const PUBLIC_TALENT_FIELDS = "id,name,region,talent_type,role,views_count,likes_count,created_at,updated_at";
const validText = (value: unknown, max: number) =>
  typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;

const TALENT_ROLES_BY_TYPE = {
  COSPLAY: ["COSPLAYER"],
  EVENT: ["COSPLAY JUDGES", "MC", "PERFORMANCE", "DUBBING JUDGES"],
} as const;

function isValidTalentRole(type: unknown, role: unknown): boolean {
  if (type !== "COSPLAY" && type !== "EVENT") return false;
  if (typeof role !== "string") return false;
  return (TALENT_ROLES_BY_TYPE[type] as readonly string[]).includes(role.trim());
}

function talentRoleValidationMessage(type: "COSPLAY" | "EVENT"): string {
  return type === "COSPLAY"
    ? "Role untuk tipe COSPLAY harus COSPLAYER."
    : "Role EVENT yang diizinkan: COSPLAY JUDGES, MC, PERFORMANCE, atau DUBBING JUDGES.";
}

async function buildTalentList(admin: boolean, detailTalentId?: string) {
  const supabase = getTalentSupabase();
  // Keep each select literal so Supabase's generated TypeScript types can
  // infer the row shape correctly (a conditional select string becomes ParserError).
  // Execute each query independently so Supabase infers the selected row
  // type for both admin and public projections without a union builder type.
  let talents: Array<{ id: string }> = [];

  if (admin) {
    let query = supabase.from("talents").select(TALENT_FIELDS);
    if (detailTalentId) query = query.eq("id", detailTalentId);
    else query = query.order("created_at", { ascending: false });

    const { data, error } = await query;
    if (error) throw error;
    talents = data || [];
  } else {
    let query = supabase.from("talents").select(PUBLIC_TALENT_FIELDS).eq("is_active", true);
    if (detailTalentId) query = query.eq("id", detailTalentId);
    else query = query.order("views_count", { ascending: false }).order("likes_count", { ascending: false }).order("created_at", { ascending: false });

    const { data, error } = await query;
    if (error) throw error;
    talents = data || [];
  }

  const ids = talents.map((talent) => talent.id);
  if (!ids.length) return [];

  // Public catalog needs only the primary image. Full photo sets and bookings
  // are fetched only for a profile detail request. Admin keeps its full data.
  let photoQuery = supabase.from("talent_photos")
    .select("id,talent_id,sort_order,is_primary,optimized_storage_path,thumbnail_storage_path")
    .in("talent_id", ids)
    .order("sort_order", { ascending: true });
  if (!admin && !detailTalentId) photoQuery = photoQuery.eq("is_primary", true);

  const bookingQuery = admin
    ? supabase.from("talent_bookings")
        .select("talent_id,booking_date,status")
        .in("talent_id", ids)
        .gte("booking_date", new Date().toISOString().slice(0, 10))
        .order("booking_date", { ascending: true })
    : detailTalentId
      ? supabase.from("public_talent_bookings")
          .select("talent_id,booking_date,status")
          .in("talent_id", ids)
          .gte("booking_date", new Date().toISOString().slice(0, 10))
          .order("booking_date", { ascending: true })
      : Promise.resolve({ data: [], error: null });

  const [{ data: photos, error: photoError }, bookingResult] = await Promise.all([
    photoQuery,
    bookingQuery,
  ]);
  if (photoError) throw photoError;
  if (bookingResult.error) throw bookingResult.error;
  const bookings = bookingResult.data || [];

  const safePhotos = await Promise.all((photos || []).map(async (photo) => ({
    id: photo.id,
    talent_id: photo.talent_id,
    sort_order: photo.sort_order,
    is_primary: photo.is_primary,
    // Public catalog requests only need thumbnails. Full previews are signed
    // on demand when a visitor opens one talent profile. Admin retains previews
    // for its existing photo-management workflow.
    preview_url: admin || detailTalentId
      ? await signTalentPath(photo.optimized_storage_path, 600)
      : null,
    thumbnail_url: await signTalentPath(photo.thumbnail_storage_path, 600),
  })));

  return (talents || []).map((talent) => ({
    ...talent,
    photos: safePhotos.filter((photo) => photo.talent_id === talent.id),
    bookings: (bookings || [])
      .filter((booking) => booking.talent_id === talent.id)
      .map((booking) => ({ date: booking.booking_date, status: booking.status })),
  }));
}

export async function GET(request: NextRequest) {
  try {
    const adminMode = request.nextUrl.searchParams.get("admin") === "1";
    if (adminMode && !(await requireTalentAdmin(request))) {
      return talentJson({ error: "Sesi admin tidak valid." }, 401);
    }

    const detailTalentId = request.nextUrl.searchParams.get("detail") || undefined;
    if (detailTalentId && !/^[0-9a-f-]{36}$/i.test(detailTalentId)) {
      return talentJson({ error: "ID talent tidak valid." }, 400);
    }

    const talents = await buildTalentList(adminMode, detailTalentId);
    if (detailTalentId && !talents.length) {
      return talentJson({ error: "Talent tidak ditemukan." }, 404);
    }
    return talentJson({ success: true, talents });
  } catch (error) {
    console.error("Talent list failed:", error);
    return talentJson({ error: "Gagal memuat data talent." }, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) {
      return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    }
    if (!(await requireTalentAdmin(request))) {
      return talentJson({ error: "Sesi admin tidak valid." }, 401);
    }

    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        (body.is_active !== undefined && typeof body.is_active !== "boolean") ||
        !validText(body.name, 120) || !validText(body.region, 150) ||
        !["COSPLAY", "EVENT"].includes(body.talent_type) ||
        !validText(body.role, 120) ||
        !Number.isInteger(body.age) || body.age < 1 || body.age > 120) {
      return talentJson({ error: "Data talent tidak valid. Periksa nama, usia, wilayah, tipe, dan role." }, 400);
    }

    if (!isValidTalentRole(body.talent_type, body.role)) {
      return talentJson({
        error: talentRoleValidationMessage(body.talent_type),
      }, 400);
    }

    const supabase = getTalentSupabase();
    const { data, error } = await supabase.from("talents").insert({
      name: body.name.trim(),
      age: body.age,
      region: body.region.trim(),
      talent_type: body.talent_type,
      role: body.role.trim(),
      is_active: body.is_active !== false,
    }).select(TALENT_FIELDS).single();
    if (error) throw error;

    return talentJson({ success: true, talent: data }, 201);
  } catch (error) {
    console.error("Create talent failed:", error);
    return talentJson({ error: "Gagal menambahkan talent." }, 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) {
      return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    }
    if (!(await requireTalentAdmin(request))) {
      return talentJson({ error: "Sesi admin tidak valid." }, 401);
    }

    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.id)) {
      return talentJson({ error: "ID talent tidak valid." }, 400);
    }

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
    if (!Object.keys(updates).length) {
      return talentJson({ error: "Tidak ada perubahan yang dikirim." }, 400);
    }

    // Validate the effective type/role pair before sending an UPDATE to Postgres.
    // This also protects partial edits that change only the type or only the role.
    if (updates.talent_type !== undefined || updates.role !== undefined) {
      const supabase = getTalentSupabase();
      const { data: current, error: currentError } = await supabase.from("talents")
        .select("talent_type,role").eq("id", body.id).maybeSingle();
      if (currentError) throw currentError;
      if (!current) return talentJson({ error: "Talent tidak ditemukan." }, 404);

      const effectiveType = updates.talent_type ?? current.talent_type;
      const effectiveRole = updates.role ?? current.role;
      if (!isValidTalentRole(effectiveType, effectiveRole)) {
        const validType = effectiveType === "COSPLAY" || effectiveType === "EVENT"
          ? effectiveType
          : "EVENT";
        return talentJson({
          error: talentRoleValidationMessage(validType),
        }, 400);
      }
    }

    const supabase = getTalentSupabase();
    const { data, error } = await supabase.from("talents").update(updates)
      .eq("id", body.id).select(TALENT_FIELDS).maybeSingle();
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
    if (request.headers.get("origin") !== request.nextUrl.origin) {
      return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    }
    if (!(await requireTalentAdmin(request))) {
      return talentJson({ error: "Sesi admin tidak valid." }, 401);
    }

    const id = request.nextUrl.searchParams.get("id") || "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      return talentJson({ error: "ID talent tidak valid." }, 400);
    }

    const supabase = getTalentSupabase();
    const { data: existing, error: lookupError } = await supabase.from("talents")
      .select("id").eq("id", id).maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing) return talentJson({ error: "Talent tidak ditemukan." }, 404);

    // Snapshot photo paths before removing dependent rows.
    const { data: photos, error: photosError } = await supabase.from("talent_photos")
      .select("id,original_storage_path,optimized_storage_path,thumbnail_storage_path")
      .eq("talent_id", id);
    if (photosError) throw photosError;

    // Delete the parent record in one database operation. Existing foreign-key
    // cascade rules handle related bookings and photo metadata together.
    const { data: deleted, error: deleteError } = await supabase.from("talents")
      .delete().eq("id", id).select("id").maybeSingle();
    if (deleteError) throw deleteError;
    if (!deleted) return talentJson({ error: "Talent tidak berhasil dihapus." }, 409);

    const { data: remaining, error: verifyError } = await supabase.from("talents")
      .select("id").eq("id", id).maybeSingle();
    if (verifyError) throw verifyError;
    if (remaining) return talentJson({ error: "Penghapusan belum terverifikasi." }, 500);

    const storagePaths = Array.from(new Set((photos || []).flatMap((photo) => [
      photo.original_storage_path,
      photo.optimized_storage_path,
      photo.thumbnail_storage_path,
    ]).filter((path): path is string => typeof path === "string" && path.length > 0)));

    let cleanupPending = false;
    if (storagePaths.length) {
      const { error: storageError } = await supabase.storage.from(TALENT_BUCKET).remove(storagePaths);
      if (storageError) {
        cleanupPending = true;
        console.error("Deleted talent storage cleanup failed:", storageError.message);
      }
    }

    return talentJson({
      success: true,
      deletedId: id,
      cleanupPending,
      ...(cleanupPending ? { warning: "Profil talent sudah dihapus, tetapi sebagian file foto belum berhasil dibersihkan." } : {}),
    });
  } catch (error) {
    console.error("Delete talent failed:", error);
    return talentJson({ error: "Gagal menghapus talent." }, 500);
  }
}
