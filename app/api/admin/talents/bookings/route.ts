import { NextRequest } from "next/server";
import { getTalentSupabase, requireTalentAdmin, talentJson } from "../../../../../lib/talent-server";

export const runtime = "nodejs";

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function POST(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    if (!(await requireTalentAdmin(request))) return talentJson({ error: "Sesi admin tidak valid." }, 401);
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.talent_id !== "string" || !validDate(body.booking_date)) {
      return talentJson({ error: "Talent dan tanggal booking wajib valid." }, 400);
    }
    const supabase = getTalentSupabase();
    const { data: talent, error: talentError } = await supabase.from("talents")
      .select("id,name,is_active").eq("id", body.talent_id).maybeSingle();
    if (talentError || !talent || !talent.is_active) return talentJson({ error: "Talent tidak ditemukan atau tidak aktif." }, 404);
    const { data: booking, error } = await supabase.from("talent_bookings").insert({
      talent_id: talent.id,
      booking_date: body.booking_date,
      status: "BOOKED",
    }).select("id,talent_id,talent_name_snapshot,booking_date,status").single();
    if (error) {
      if (error.code === "23505") return talentJson({ error: "Tanggal tersebut sudah ditandai booked." }, 409);
      throw error;
    }
    await supabase.from("talent_booking_logs").insert({
      booking_id: booking.id,
      talent_id: talent.id,
      talent_name_snapshot: talent.name,
      booking_date: body.booking_date,
      action: "BOOKED",
      actor_label: "admin",
    });
    return talentJson({ success: true, booking }, 201);
  } catch (error) {
    console.error("Create talent booking failed:", error);
    return talentJson({ error: "Gagal menyimpan tanggal booking." }, 500);
  }
}

export async function DELETE(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) return talentJson({ error: "Permintaan tidak diizinkan." }, 403);
    if (!(await requireTalentAdmin(request))) return talentJson({ error: "Sesi admin tidak valid." }, 401);
    const talentId = request.nextUrl.searchParams.get("talent_id");
    const bookingDate = request.nextUrl.searchParams.get("booking_date");
    if (!talentId || !validDate(bookingDate)) return talentJson({ error: "Talent dan tanggal booking wajib valid." }, 400);
    const supabase = getTalentSupabase();
    const { data: booking, error: lookupError } = await supabase.from("talent_bookings")
      .select("id,talent_id,talent_name_snapshot,booking_date").eq("talent_id", talentId)
      .eq("booking_date", bookingDate).maybeSingle();
    if (lookupError) throw lookupError;
    if (!booking) return talentJson({ error: "Tanggal booked tidak ditemukan." }, 404);
    const { error } = await supabase.from("talent_bookings").delete().eq("id", booking.id);
    if (error) throw error;
    const { error: logError } = await supabase.from("talent_booking_logs").insert({
      booking_id: booking.id,
      talent_id: booking.talent_id,
      talent_name_snapshot: booking.talent_name_snapshot,
      booking_date: booking.booking_date,
      action: "AVAILABLE",
      actor_label: "admin",
    });
    if (logError) console.error("Talent booking audit log insert failed:", logError.message);
    return talentJson({ success: true });
  } catch (error) {
    console.error("Delete talent booking failed:", error);
    return talentJson({ error: "Gagal memperbarui tanggal booking." }, 500);
  }
}
