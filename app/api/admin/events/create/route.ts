import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash, randomUUID } from "crypto";
import { uploadEventPosterAssets } from "../../../../../lib/event-poster";

export const runtime = "nodejs";

const ADMIN_COOKIE_NAME = "ngipen_admin_session";
const POSTER_BUCKET = "posters";
const MAX_POSTER_SIZE = 3 * 1024 * 1024;
const EVENT_COLUMNS = "id, organizer_id, title, slug, description, poster_url, poster_thumbnail_url, poster_optimized_url, categories, province, city, venue_address, start_date, end_date, start_time, end_time, ticket_type, ticket_url, registration_url, social_link, moderation_status, is_hidden, is_sponsored, sponsored_priority, sponsored_start, sponsored_end, views, saves_count, avg_rating, rating_count, organizer_name, created_at";
const ALLOWED_CATEGORIES = ["Cosplay", "Performance", "Pefomance", "Market", "Game", "Comic", "Roleplay"];
const ALLOWED_PROVINCES = [
  "Aceh", "Sumatera Utara", "Sumatera Barat", "Riau", "Jambi", "Sumatera Selatan",
  "Bengkulu", "Lampung", "Kepulauan Bangka Belitung", "Kepulauan Riau", "DKI Jakarta",
  "Jawa Barat", "Jawa Tengah", "DI Yogyakarta", "Jawa Timur", "Banten", "Bali",
  "Nusa Tenggara Barat", "Nusa Tenggara Timur", "Kalimantan Barat", "Kalimantan Tengah",
  "Kalimantan Selatan", "Kalimantan Timur", "Kalimantan Utara", "Sulawesi Utara",
  "Sulawesi Tengah", "Sulawesi Selatan", "Sulawesi Tenggara", "Gorontalo",
  "Sulawesi Barat", "Maluku", "Maluku Utara", "Papua", "Papua Barat", "Papua Selatan",
  "Papua Tengah", "Papua Pegunungan", "Papua Barat Daya",
];

function json(data: object, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Konfigurasi Supabase server belum lengkap.");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function hasValidAdminSession(request: NextRequest, supabase: ReturnType<typeof getSupabaseAdmin>) {
  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;
  const { data, error } = await supabase.from("admin_sessions").select("token_hash")
    .eq("token_hash", hashToken(token)).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error) {
    console.error("Admin event upload session check error:", error);
    throw new Error("Gagal memeriksa sesi admin.");
  }
  return Boolean(data);
}

function isValidUrl(value: string) {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function slugify(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function GET(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    if (!(await hasValidAdminSession(request, supabase))) return json({ success: false, error: "Sesi admin tidak valid." }, 401);
    return json({ success: true });
  } catch (error) {
    console.error("Admin event upload access error:", error);
    return json({ success: false, error: "Tidak dapat memeriksa akses Admin." }, 500);
  }
}

export async function POST(request: NextRequest) {
  let supabase: ReturnType<typeof getSupabaseAdmin> | null = null;
  let uploadedPaths: string[] = [];

  try {
    const origin = request.headers.get("origin");
    if (!origin || origin !== request.nextUrl.origin) return json({ success: false, error: "Permintaan tidak diizinkan." }, 403);

    supabase = getSupabaseAdmin();
    if (!(await hasValidAdminSession(request, supabase))) return json({ success: false, error: "Sesi admin tidak valid atau telah berakhir." }, 401);

    const form = await request.formData();
    const value = (key: string) => {
      const item = form.get(key);
      return typeof item === "string" ? item.trim() : "";
    };

    const title = value("title");
    const description = value("description");
    const province = value("province");
    const city = value("city");
    const venue = value("venue_address");
    const startDate = value("start_date");
    const endDate = value("end_date");
    const startTime = value("start_time");
    const endTime = value("end_time");
    const ticketType = value("ticket_type");
    const ticketUrl = value("ticket_url");
    const registrationUrl = value("registration_url");
    const socialLink = value("social_link");

    if (title.length < 3 || title.length > 150) return json({ success: false, error: "Judul event harus 3–150 karakter." }, 400);
    if (description.length < 20 || description.length > 5000) return json({ success: false, error: "Deskripsi event harus 20–5.000 karakter." }, 400);
    if (!ALLOWED_PROVINCES.includes(province)) return json({ success: false, error: "Provinsi tidak valid." }, 400);
    if (!city || city.length > 100) return json({ success: false, error: "Kota/kabupaten wajib diisi (maksimal 100 karakter)." }, 400);
    if (!venue || venue.length > 300) return json({ success: false, error: "Alamat/tempat acara wajib diisi (maksimal 300 karakter)." }, 400);
    if (!isValidDate(startDate) || !isValidDate(endDate) || endDate < startDate) return json({ success: false, error: "Tanggal event tidak valid." }, 400);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)) return json({ success: false, error: "Jam event tidak valid." }, 400);
    if (ticketType !== "Gratis" && ticketType !== "Berbayar") return json({ success: false, error: "Jenis tiket tidak valid." }, 400);
    if (ticketType === "Berbayar" && !ticketUrl) return json({ success: false, error: "Link tiket wajib untuk event berbayar." }, 400);
    if (![ticketUrl, registrationUrl, socialLink].every(isValidUrl)) return json({ success: false, error: "Link harus menggunakan http:// atau https:// yang valid." }, 400);

    let categories: unknown;
    try { categories = JSON.parse(value("categories")); } catch { categories = null; }
    if (!Array.isArray(categories) || categories.length < 1 || categories.length > ALLOWED_CATEGORIES.length ||
      categories.some((item) => typeof item !== "string" || !ALLOWED_CATEGORIES.includes(item)) ||
      new Set(categories).size !== categories.length) {
      return json({ success: false, error: "Kategori event tidak valid. Pilih minimal satu kategori." }, 400);
    }

    const poster = form.get("poster");
    if (!(poster instanceof File) || poster.size === 0) return json({ success: false, error: "Poster event wajib diunggah." }, 400);
    if (poster.size > MAX_POSTER_SIZE) return json({ success: false, error: "Ukuran poster maksimal 3 MB." }, 400);
    if (!["image/jpeg", "image/png", "image/webp"].includes(poster.type)) return json({ success: false, error: "Format poster harus JPG, PNG, atau WebP." }, 400);

    const posterBuffer = Buffer.from(await poster.arrayBuffer());
    let posterAssets;
    try {
      posterAssets = await uploadEventPosterAssets(supabase, posterBuffer, poster.type);
      uploadedPaths = posterAssets.uploadedPaths;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const invalid = message.includes("tidak valid") || message.includes("Rasio poster");
      return json({ success: false, error: invalid ? message : "Gagal memproses atau mengunggah poster event." }, invalid ? 400 : 500);
    }
    const posterUrl = posterAssets.posterUrl;
    const baseSlug = slugify(title) || "event";
    const slug = `${baseSlug}-${randomUUID().slice(0, 8)}`;

    const payload = {
      organizer_id: null,
      organizer_name: "MAKICOS",
      title,
      slug,
      description,
      poster_url: posterUrl,
      poster_thumbnail_url: posterAssets.thumbnailUrl,
      poster_optimized_url: posterAssets.optimizedUrl,
      categories,
      province,
      city,
      venue_address: venue,
      start_date: startDate,
      end_date: endDate,
      start_time: startTime,
      end_time: endTime,
      ticket_type: ticketType,
      ticket_url: ticketUrl || null,
      registration_url: registrationUrl || null,
      social_link: socialLink || null,
      moderation_status: "Approved",
      moderation_reason: null,
      is_hidden: false,
      is_sponsored: false,
      sponsored_priority: 0,
      sponsored_start: null,
      sponsored_end: null,
      views: 0,
      saves_count: 0,
      avg_rating: 0,
      rating_count: 0,
    };

    const { data: event, error: insertError } = await supabase.from("events").insert(payload).select(EVENT_COLUMNS).single();
    if (insertError || !event) {
      console.error("Admin event insert error:", insertError);
      const { error: cleanupError } = await supabase.storage.from(POSTER_BUCKET).remove(uploadedPaths);
      if (cleanupError) console.error("Admin event poster cleanup error:", cleanupError);
      uploadedPaths = [];
      return json({ success: false, error: "Gagal menyimpan event. Silakan coba kembali." }, 500);
    }

    return json({ success: true, event }, 201);
  } catch (error) {
    console.error("Admin event create API error:", error);
    if (supabase && uploadedPaths.length > 0) {
      const { error: cleanupError } = await supabase.storage.from(POSTER_BUCKET).remove(uploadedPaths);
      if (cleanupError) console.error("Admin event poster cleanup error:", cleanupError);
    }
    return json({ success: false, error: "Terjadi kesalahan pada server saat menyimpan event." }, 500);
  }
}
