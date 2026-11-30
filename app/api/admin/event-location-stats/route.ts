import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(data: object, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  response.headers.set("Pragma", "no-cache");
  return response;
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Konfigurasi Supabase server belum lengkap.");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function normalizeLocation(value: unknown) {
  const cleaned = String(value ?? "").trim().replace(/\s+/g, " ");
  return cleaned ? cleaned.toLocaleLowerCase("id-ID") : "";
}

function displayLocation(value: unknown) {
  const cleaned = String(value ?? "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  return cleaned.toLocaleLowerCase("id-ID").replace(/(^|[ -])([a-z])/g, (_match, separator, letter) => separator + letter.toLocaleUpperCase("id-ID"));
}

function normalizeStatus(value: unknown) {
  return String(value ?? "").trim().toLocaleLowerCase("id-ID");
}

type TimeStatus = "upcoming" | "ongoing" | "completed";

function getEventTimeStatus(startDate: string | null, endDate: string | null, startTime: string | null, endTime: string | null, now: number): TimeStatus {
  if (!startDate || !endDate) return "upcoming";
  const start = new Date(`${startDate}T${startTime || "00:00:00"}+07:00`).getTime();
  const end = new Date(`${endDate}T${endTime || "23:59:59"}+07:00`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return "upcoming";
  if (now < start) return "upcoming";
  if (now < end) return "ongoing";
  return "completed";
}

export async function GET(request: NextRequest) {
  try {
    const token = request.cookies.get("ngipen_admin_session")?.value;
    if (!token) return json({ error: "Akses Admin diperlukan." }, 401);

    const supabase = getSupabaseAdmin();
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { data: session, error: sessionError } = await supabase
      .from("admin_sessions")
      .select("token_hash")
      .eq("token_hash", tokenHash)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();

    if (sessionError) {
      console.error("Admin location stats session error:", sessionError);
      return json({ error: "Gagal memeriksa sesi Admin." }, 500);
    }
    if (!session) return json({ error: "Sesi Admin tidak valid atau sudah berakhir." }, 401);

    type EventStatsRow = {
      id: string;
      province: string | null;
      city: string | null;
      moderation_status: string | null;
      is_hidden: boolean | null;
      start_date: string | null;
      end_date: string | null;
      start_time: string | null;
      end_time: string | null;
    };

    // Read the exact database population first, then fetch every row in
    // deterministic ranges. Verify the fetched row count before aggregating
    // so a partial read can never be presented as a complete statistic.
    // Keep each request below the Supabase/PostgREST max_rows cap (which may be lower than 500).
    // The exact-count + completeness check below ensures every event is fetched.
    const pageSize = 50;
    let allRows: EventStatsRow[] = [];
    let expectedCount = 0;
    let readComplete = false;

    for (let attempt = 0; attempt < 2 && !readComplete; attempt += 1) {
      const { count, error: countError } = await supabase
        .from("events")
        .select("id", { count: "exact", head: true });

      if (countError || count === null) {
        console.error("Admin location stats count query error:", countError);
        return json({ error: "Gagal menghitung seluruh data event." }, 500);
      }

      expectedCount = count;
      const rowsForAttempt: EventStatsRow[] = [];

      for (let from = 0; from < expectedCount; from += pageSize) {
        const to = Math.min(from + pageSize - 1, expectedCount - 1);
        const { data, error } = await supabase
          .from("events")
          .select("id,province,city,moderation_status,is_hidden,start_date,end_date,start_time,end_time")
          .order("id", { ascending: true })
          .range(from, to);

        if (error) {
          console.error("Admin location stats query error:", error);
          return json({ error: "Gagal mengambil statistik lokasi event." }, 500);
        }

        rowsForAttempt.push(...((data || []) as EventStatsRow[]));
      }

      // A count/read race or incomplete page is retried once. Do not silently
      // aggregate an incomplete dataset and report it as the full event count.
      allRows = rowsForAttempt;
      readComplete = rowsForAttempt.length === expectedCount;
    }

    if (!readComplete) {
      console.error("Admin location stats incomplete read:", {
        expectedCount,
        receivedCount: allRows.length,
      });
      return json({ error: "Data statistik belum terbaca lengkap. Silakan perbarui kembali." }, 503);
    }

    type CityStats = {
      name: string;
      total: number;
      approved: number;
      upcoming: number;
      ongoing: number;
      completed: number;
    };
    type ProvinceStats = CityStats & { cities: CityStats[] };
    const provinces = new Map<string, ProvinceStats>();
    const missing = new Map<string, CityStats>();
    const createStats = (name: string): CityStats => ({
      name, total: 0, approved: 0, upcoming: 0, ongoing: 0, completed: 0,
    });
    const now = Date.now();

    // Province/city and time statistics include all approved, non-hidden
    // events, including past, ongoing, and upcoming events.
    const approvedRows = allRows.filter(
      (row) => row.is_hidden !== true && normalizeStatus(row.moderation_status) === "approved"
    );
    const approvedTimeTotals = { total: approvedRows.length, upcoming: 0, ongoing: 0, completed: 0 };

    for (const row of approvedRows) {
      const provinceName = displayLocation(row.province) || "Provinsi belum diisi";
      const cityName = displayLocation(row.city) || "Kota belum diisi";
      const provinceKey = normalizeLocation(row.province) || "__missing_province__";
      const cityKey = normalizeLocation(row.city) || "__missing_city__";
      const timeStatus = getEventTimeStatus(row.start_date, row.end_date, row.start_time, row.end_time, now);
      approvedTimeTotals[timeStatus] += 1;

      if (provinceKey === "__missing_province__") {
        if (!missing.has("__missing_province__")) missing.set("__missing_province__", createStats("Provinsi belum diisi"));
        const stats = missing.get("__missing_province__")!;
        stats.total += 1;
        stats.approved += 1;
        stats[timeStatus] += 1;
      }
      if (cityKey === "__missing_city__") {
        if (!missing.has("__missing_city__")) missing.set("__missing_city__", createStats("Kota belum diisi"));
        const stats = missing.get("__missing_city__")!;
        stats.total += 1;
        stats.approved += 1;
        stats[timeStatus] += 1;
      }

      if (!provinces.has(provinceKey)) {
        provinces.set(provinceKey, { ...createStats(provinceName), cities: [] });
      }
      const province = provinces.get(provinceKey)!;
      province.total += 1;
      province.approved += 1;
      province[timeStatus] += 1;

      const effectiveCityName = cityKey ? cityName : "Kota belum diisi";
      let city = province.cities.find((item) => normalizeLocation(item.name) === normalizeLocation(effectiveCityName));
      if (!city) {
        city = createStats(effectiveCityName);
        province.cities.push(city);
      }
      city.total += 1;
      city.approved += 1;
      city[timeStatus] += 1;
    }

    const sorted = Array.from(provinces.values())
      .map((province) => ({
        ...province,
        cities: province.cities.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "id")),
      }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "id"));

    // Preserve the moderation chart population: every event in the database.
    const statusTotals = allRows.reduce(
      (totals, row) => {
        const status = row.is_hidden === true
          ? "hidden"
          : normalizeStatus(row.moderation_status);
        const bucket = status === "approved"
          ? "approved"
          : status === "rejected"
            ? "rejected"
            : status === "hidden"
              ? "hidden"
              : "pending";
        totals[bucket] += 1;
        totals.total += 1;
        return totals;
      },
      { total: 0, approved: 0, pending: 0, rejected: 0, hidden: 0 }
    );

    return json({
      success: true,
      totalEvents: allRows.length,
      statusTotals,
      approvedTimeTotals,
      provinceCount: sorted.length,
      provinces: sorted,
      missingLocations: Array.from(missing.values()),
    });
  } catch (error) {
    console.error("Admin location stats API error:", error);
    return json({ error: "Terjadi kesalahan pada server." }, 500);
  }
}
