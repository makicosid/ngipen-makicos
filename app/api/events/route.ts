import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { uploadEventPosterAssets } from "../../../lib/event-poster";

export const runtime = "nodejs";

const USER_COOKIE_NAME = "ngipen_session";
const ADMIN_COOKIE_NAME = "ngipen_admin_session";
const EVENT_COLUMNS = "id, organizer_id, title, slug, description, poster_url, poster_thumbnail_url, poster_optimized_url, categories, province, city, venue_address, start_date, end_date, start_time, end_time, ticket_type, ticket_url, registration_url, social_link, moderation_status, is_hidden, is_sponsored, sponsored_priority, sponsored_start, sponsored_end, views, saves_count, avg_rating, rating_count, organizer_name, created_at";

function json(data: object, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

function getSupabaseAdmin() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Konfigurasi Supabase server belum lengkap.");
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

type EventTimeStatus = "upcoming" | "ongoing" | "completed";

function getEventTimeStatus(event: any, now: number): EventTimeStatus {
  if (!event.start_date || !event.end_date) return "upcoming";
  const start = new Date(`${event.start_date}T${event.start_time || "00:00:00"}+07:00`).getTime();
  const end = new Date(`${event.end_date}T${event.end_time || "23:59:59"}+07:00`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return "upcoming";
  if (now < start) return "upcoming";
  if (now < end) return "ongoing";
  return "completed";
}

function normalizeLocation(value: unknown) {
  const cleaned = String(value ?? "").trim().replace(/\\s+/g, " ");
  return cleaned ? cleaned.toLocaleLowerCase("id-ID") : "";
}

function displayLocation(value: string) {
  return value.replace(/(^|[ -])([a-z])/g, (_match, separator, letter) =>
    separator + letter.toLocaleUpperCase("id-ID")
  );
}

function buildAdminEventStatistics(events: any[]) {
  const now = Date.now();
  const statusTotals = { total: 0, approved: 0, pending: 0, rejected: 0, hidden: 0 };
  const approvedTimeTotals = { total: 0, upcoming: 0, ongoing: 0, completed: 0 };
  type LocationCounts = { name: string; total: number; approved: number; upcoming: number; ongoing: number; completed: number };
  const provinceMap = new Map<string, LocationCounts & { cities: Map<string, LocationCounts> }>();
  const missingProvince = { total: 0, upcoming: 0, ongoing: 0, completed: 0 };
  const missingCity = { total: 0, upcoming: 0, ongoing: 0, completed: 0 };

  for (const event of events) {
    const rawStatus = String(event.moderation_status || "").trim().toLowerCase();
    const timeStatus = getEventTimeStatus(event, now);
    const hidden = event.is_hidden === true || rawStatus === "hidden";
    const bucket: "approved" | "pending" | "rejected" | "hidden" =
      hidden ? "hidden" : rawStatus === "approved" ? "approved" : rawStatus === "rejected" ? "rejected" : "pending";

    // Retain completed Rejected records, but exclude them from dashboard totals.
    if (bucket === "rejected" && timeStatus === "completed") continue;
    statusTotals[bucket] += 1;
    statusTotals.total += 1;

    if (bucket !== "approved" || hidden) continue;
    approvedTimeTotals.total += 1;
    approvedTimeTotals[timeStatus] += 1;

    const provinceKey = normalizeLocation(event.province);
    const cityKey = normalizeLocation(event.city);
    if (!provinceKey) {
      missingProvince.total += 1;
      missingProvince[timeStatus] += 1;
    }
    if (!cityKey) {
      missingCity.total += 1;
      missingCity[timeStatus] += 1;
    }

    const provinceName = provinceKey ? displayLocation(provinceKey) : "Provinsi belum diisi";
    const cityName = cityKey ? displayLocation(cityKey) : "Kota belum diisi";
    const province = provinceMap.get(provinceKey) || {
      name: provinceName, total: 0, approved: 0, upcoming: 0, ongoing: 0, completed: 0,
      cities: new Map<string, LocationCounts>(),
    };
    province.total += 1;
    province.approved += 1;
    province[timeStatus] += 1;

    const city = province.cities.get(cityKey) || {
      name: cityName, total: 0, approved: 0, upcoming: 0, ongoing: 0, completed: 0,
    };
    city.total += 1;
    city.approved += 1;
    city[timeStatus] += 1;
    province.cities.set(cityKey, city);
    provinceMap.set(provinceKey, province);
  }

  const provinces = Array.from(provinceMap.values())
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "id"))
    .map((province) => ({
      ...province,
      cities: Array.from(province.cities.values()).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "id")),
    }));
  const missingLocations = [
    ...(missingProvince.total ? [{ name: "Provinsi belum diisi", ...missingProvince, approved: missingProvince.total }] : []),
    ...(missingCity.total ? [{ name: "Kota belum diisi", ...missingCity, approved: missingCity.total }] : []),
  ];

  return {
    success: true,
    totalEvents: statusTotals.total,
    statusTotals,
    approvedTimeTotals,
    provinceCount: provinces.length,
    provinces,
    missingLocations,
  };
}

async function hasValidAdminSession(
  request: NextRequest,
  supabase: ReturnType<typeof getSupabaseAdmin>
) {
  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;

  const { data, error } = await supabase
    .from("admin_sessions")
    .select("token_hash")
    .eq("token_hash", hashToken(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) {
    console.error("Event API admin session check error:", error);
    throw new Error("Gagal memeriksa sesi admin.");
  }

  return Boolean(data);
}

export async function GET(request: NextRequest) {
  try {
    const supabase = getSupabaseAdmin();
    const isAdmin = await hasValidAdminSession(request, supabase);

    // Admin list and statistics are generated from one complete dataset.
    // Pagination prevents PostgREST's row limit from truncating the source.
    const events: any[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      let query = supabase
        .from("events")
        .select(EVENT_COLUMNS)
        .order("created_at", { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (!isAdmin) {
        query = query
          .eq("moderation_status", "Approved")
          .eq("is_hidden", false);
      }

      const { data: page, error } = await query;
      if (error) {
        console.error("Get events API error:", error);
        return json({ error: "Gagal memuat data event." }, 500);
      }
      events.push(...(page || []));
      if (!page || page.length < pageSize) break;
    }

    // Ambil identitas publik penyelenggara dari tabel users.
    // Hanya display_name yang digunakan; username login tidak pernah dikirim.
    const organizerIds = Array.from(new Set(
      (events || []).map((event: any) => String(event.organizer_id || "")).filter(Boolean)
    ));
    const organizerProfiles = new Map<string, { display_name: string; avatar_url: string }>();

    for (let offset = 0; offset < organizerIds.length; offset += 200) {
      const { data: profiles, error: profilesError } = await supabase
        .from("users")
        .select("id, display_name, avatar_url")
        .in("id", organizerIds.slice(offset, offset + 200));

      if (profilesError) {
        console.error("Get organizer public profiles error:", profilesError);
        return json({ error: "Gagal mengambil nama penyelenggara." }, 500);
      }

      (profiles || []).forEach((profile: any) => {
        organizerProfiles.set(String(profile.id), {
          display_name: String(profile.display_name || "Penyelenggara"),
          avatar_url: String(profile.avatar_url || ""),
        });
      });
    }

    const safeEvents = (events || []).map((event: any) => ({
      ...event,
      organizer_id: isAdmin ? event.organizer_id : null,
      organizer_name: organizerProfiles.get(String(event.organizer_id || ""))?.display_name || String(event.organizer_name || "Penyelenggara"),
      organizer_avatar: organizerProfiles.get(String(event.organizer_id || ""))?.avatar_url || "",
    }));

    return json({
      success: true,
      events: safeEvents,
      ...(isAdmin ? { statistics: buildAdminEventStatistics(events) } : {}),
    });
  } catch (error) {
    console.error("Events API error:", error);
    return json({ error: "Terjadi kesalahan pada server." }, 500);
  }
}

const POSTER_BUCKET = "posters";
const MAX_POSTER_SIZE = 3 * 1024 * 1024;

const ALLOWED_CATEGORIES = [
  "Cosplay",
  "Performance",
  "Pefomance",
  "Market",
  "Game",
  "Comic",
  "Roleplay",
];

const ALLOWED_PROVINCES = [
  "Aceh", "Sumatera Utara", "Sumatera Barat", "Riau", "Jambi",
  "Sumatera Selatan", "Bengkulu", "Lampung", "Kepulauan Bangka Belitung",
  "Kepulauan Riau", "DKI Jakarta", "Jawa Barat", "Jawa Tengah",
  "DI Yogyakarta", "Jawa Timur", "Banten", "Bali",
  "Nusa Tenggara Barat", "Nusa Tenggara Timur", "Kalimantan Barat",
  "Kalimantan Tengah", "Kalimantan Selatan", "Kalimantan Timur",
  "Kalimantan Utara", "Sulawesi Utara", "Sulawesi Tengah",
  "Sulawesi Selatan", "Sulawesi Tenggara", "Gorontalo",
  "Sulawesi Barat", "Maluku", "Maluku Utara", "Papua",
  "Papua Barat", "Papua Selatan", "Papua Tengah",
  "Papua Pegunungan", "Papua Barat Daya",
];

async function getUserSession(
  request: NextRequest,
  supabase: ReturnType<typeof getSupabaseAdmin>
) {
  const token = request.cookies.get(USER_COOKIE_NAME)?.value;
  if (!token) return null;

  const { data, error } = await supabase
    .from("ngipen_sessions")
    .select("user_id")
    .eq("token_hash", hashToken(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error) {
    console.error("Create event session check error:", error);
    throw new Error("Gagal memeriksa sesi login.");
  }

  return data;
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
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// POST: Membuat event dan mengunggah poster melalui server.
export async function POST(request: NextRequest) {
  let uploadedPaths: string[] = [];
  let supabase: ReturnType<typeof getSupabaseAdmin> | null = null;

  try {
    const origin = request.headers.get("origin");

    if (!origin || origin !== request.nextUrl.origin) {
      return json({ error: "Permintaan tidak diizinkan." }, 403);
    }

    supabase = getSupabaseAdmin();

    const session = await getUserSession(request, supabase);

    if (!session) {
      return json({
        error: "Sesi login tidak valid. Silakan login kembali.",
      }, 401);
    }

    const { data: user, error: userError } = await supabase
      .from("users")
      .select("id, display_name")
      .eq("id", session.user_id)
      .maybeSingle();

    if (userError || !user) {
      return json({
        error: "Akun pengguna tidak ditemukan.",
      }, 401);
    }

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
    const startTime = value("start_time") || "09:00";
    const endTime = value("end_time") || "18:00";
    const ticketType = value("ticket_type");
    const ticketUrl = value("ticket_url");
    const registrationUrl = value("registration_url");
    const socialLink = value("social_link");

    if (title.length < 3 || title.length > 150) {
      return json({
        error: "Judul event harus 3–150 karakter.",
      }, 400);
    }

    if (description.length < 20 || description.length > 5000) {
      return json({
        error: "Deskripsi event harus 20–5.000 karakter.",
      }, 400);
    }

    if (!ALLOWED_PROVINCES.includes(province)) {
      return json({ error: "Provinsi tidak valid." }, 400);
    }

    if (!city || city.length > 100) {
      return json({
        error: "Kota/kabupaten wajib diisi (maksimal 100 karakter).",
      }, 400);
    }

    if (!venue || venue.length > 300) {
      return json({
        error: "Alamat/tempat acara wajib diisi (maksimal 300 karakter).",
      }, 400);
    }

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
      endDate < startDate
    ) {
      return json({ error: "Tanggal event tidak valid." }, 400);
    }

    if (
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)
    ) {
      return json({ error: "Jam event tidak valid." }, 400);
    }

    if (
      ticketType !== "Gratis" &&
      ticketType !== "Berbayar"
    ) {
      return json({ error: "Jenis tiket tidak valid." }, 400);
    }

    if (ticketType === "Berbayar" && !ticketUrl) {
      return json({
        error: "Link tiket wajib untuk event berbayar.",
      }, 400);
    }

    if (
      ![ticketUrl, registrationUrl, socialLink].every(isValidUrl)
    ) {
      return json({
        error: "Link harus menggunakan http:// atau https:// yang valid.",
      }, 400);
    }

    let categories: unknown;

    try {
      categories = JSON.parse(value("categories"));
    } catch {
      categories = null;
    }

    if (
      !Array.isArray(categories) ||
      categories.length < 1 ||
      categories.length > ALLOWED_CATEGORIES.length ||
      categories.some(
        (item) =>
          typeof item !== "string" ||
          !ALLOWED_CATEGORIES.includes(item)
      ) ||
      new Set(categories).size !== categories.length
    ) {
      return json({
        error: "Kategori event tidak valid. Pilih minimal satu kategori.",
      }, 400);
    }

    const poster = form.get("poster");

    if (!(poster instanceof File) || poster.size === 0) {
      return json({
        error: "Poster event wajib diunggah.",
      }, 400);
    }

    if (poster.size > MAX_POSTER_SIZE) {
      return json({
        error: "Ukuran poster maksimal 3 MB.",
      }, 400);
    }

    if (
      !["image/jpeg", "image/png", "image/webp"].includes(poster.type)
    ) {
      return json({
        error: "Format poster harus JPG, PNG, atau WebP.",
      }, 400);
    }

    const posterBuffer = Buffer.from(await poster.arrayBuffer());
    let posterAssets;
    try {
      posterAssets = await uploadEventPosterAssets(supabase, posterBuffer, poster.type);
      uploadedPaths = posterAssets.uploadedPaths;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const invalid = message.includes("tidak valid") || message.includes("Rasio poster");
      return json({ error: invalid ? message : "Gagal memproses atau mengunggah poster event." }, invalid ? 400 : 500);
    }
    const posterUrl = posterAssets.posterUrl;

    const payload = {
      organizer_id: user.id,
      title,
      slug: slugify(title),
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
      moderation_status: "Pending",
      is_sponsored: false,
      sponsored_priority: 0,
      views: 0,
      saves_count: 0,
      avg_rating: 0,
      rating_count: 0,
      organizer_name: user.display_name || "Penyelenggara",
    };

    const { data: event, error: insertError } = await supabase
      .from("events")
      .insert(payload)
      .select(EVENT_COLUMNS)
      .single();

    if (insertError || !event) {
      console.error("Create event insert error:", insertError);

      if (uploadedPaths.length > 0) {
        const { error: cleanupError } = await supabase.storage
          .from(POSTER_BUCKET)
          .remove(uploadedPaths);

        if (cleanupError) {
          console.error("Event poster cleanup error:", cleanupError);
        }

        uploadedPaths = [];
      }

      return json({
        error: "Gagal menyimpan event. Silakan coba kembali.",
      }, 500);
    }

    return json({ success: true, event }, 201);
  } catch (error) {
    console.error("Create event API error:", error);

    if (supabase && uploadedPaths.length > 0) {
      const { error: cleanupError } = await supabase.storage
        .from(POSTER_BUCKET)
        .remove(uploadedPaths);

      if (cleanupError) {
        console.error("Event poster cleanup error:", cleanupError);
      }
    }

    return json({
      error: "Terjadi kesalahan pada server saat menyimpan event.",
    }, 500);
  }
}
