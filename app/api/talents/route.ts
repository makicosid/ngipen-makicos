import { NextRequest } from "next/server";
import { getTalentSupabase, signTalentPath, talentJson } from "../../../lib/talent-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const supabase = getTalentSupabase();
    const talentId = request.nextUrl.searchParams.get("id");
    // Read directly from the source table so deleted/inactive records cannot
    // survive through a stale or materialized public view.
    let query = supabase.from("talents")
      .select("id,name,region,talent_type,role,created_at,updated_at")
      .eq("is_active", true)
      .order("name", { ascending: true });
    if (talentId) query = query.eq("id", talentId);
    const { data: talents, error } = await query;
    if (error) {
      console.error("Talent catalog query failed:", error.message);
      return talentJson({ error: "Gagal memuat katalog talent." }, 500);
    }
    const ids = (talents || []).map((talent) => talent.id);
    if (!ids.length) return talentJson({ success: true, talents: [] });

    const [{ data: photos, error: photoError }, { data: bookings, error: bookingError }] = await Promise.all([
      supabase.from("talent_photos")
        .select("id,talent_id,sort_order,is_primary,optimized_storage_path,thumbnail_storage_path")
        .in("talent_id", ids)
        .order("sort_order", { ascending: true }),
      supabase.from("public_talent_bookings")
        .select("talent_id,booking_date,status")
        .in("talent_id", ids)
        .gte("booking_date", new Date().toISOString().slice(0, 10))
        .order("booking_date", { ascending: true }),
    ]);
    if (photoError || bookingError) {
      console.error("Talent catalog details query failed.");
      return talentJson({ error: "Gagal memuat detail katalog talent." }, 500);
    }
    const photoRows = await Promise.all((photos || []).map(async (photo) => ({
      id: photo.id,
      talent_id: photo.talent_id,
      sort_order: photo.sort_order,
      is_primary: photo.is_primary,
      preview_url: await signTalentPath(photo.optimized_storage_path, 600),
      thumbnail_url: await signTalentPath(photo.thumbnail_storage_path, 600),
    })));
    const result = (talents || []).map((talent) => ({
      ...talent,
      photos: photoRows.filter((photo) => photo.talent_id === talent.id),
      bookings: (bookings || [])
        .filter((booking) => booking.talent_id === talent.id)
        .map((booking) => ({ date: booking.booking_date, status: booking.status })),
    }));
    return talentJson({ success: true, talents: result });
  } catch (error) {
    console.error("Talent catalog API failed:", error);
    return talentJson({ error: "Terjadi kesalahan pada server." }, 500);
  }
}
