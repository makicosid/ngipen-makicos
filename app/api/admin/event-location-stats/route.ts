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

    // Aggregate the complete events table inside PostgreSQL. This avoids
    // PostgREST row caps and prevents partial pages from producing stale totals.
    const { data: statistics, error: statisticsError } = await supabase.rpc(
      "get_admin_event_statistics"
    );

    if (statisticsError) {
      console.error("Admin event statistics RPC error:", statisticsError);
      return json({ error: "Gagal mengambil statistik event dari database." }, 500);
    }

    if (
      !statistics ||
      typeof statistics !== "object" ||
      statistics.success !== true ||
      !statistics.statusTotals ||
      !Array.isArray(statistics.provinces) ||
      !Array.isArray(statistics.missingLocations)
    ) {
      console.error("Admin event statistics RPC returned an invalid payload.");
      return json({ error: "Format statistik event dari database tidak valid." }, 500);
    }

    // Keep the Rejected statistic aligned with the Admin moderation tab:
    // rejected events are counted only while they are Upcoming or Ongoing.
    // Use pagination so the count is not affected by PostgREST row limits.
    const rejectedEvents: Array<{
      start_date: string | null;
      end_date: string | null;
      start_time: string | null;
      end_time: string | null;
    }> = [];
    const pageSize = 1000;
    for (let from = 0; ; from += pageSize) {
      const { data: rejectedPage, error: rejectedError } = await supabase
        .from("events")
        .select("start_date, end_date, start_time, end_time")
        .eq("moderation_status", "Rejected")
        .range(from, from + pageSize - 1);

      if (rejectedError) {
        console.error("Admin rejected event count error:", rejectedError);
        return json({ error: "Gagal menghitung event Rejected yang masih aktif." }, 500);
      }

      const rows = rejectedPage ?? [];
      rejectedEvents.push(...rows);
      if (rows.length < pageSize) break;
    }

    const now = Date.now();
    const rejectedActiveCount = rejectedEvents.filter((event) =>
      getEventTimeStatus(
        event.start_date,
        event.end_date,
        event.start_time,
        event.end_time,
        now
      ) !== "completed"
    ).length;

    // Completed Rejected records remain in the database, but are excluded
    // from every moderation-statistics total, including the overall total.
    const completedRejectedCount = rejectedEvents.length - rejectedActiveCount;

    const statusTotals = {
      ...statistics.statusTotals,
      rejected: rejectedActiveCount,
    };
    statusTotals.total =
      Number(statusTotals.approved || 0) +
      Number(statusTotals.pending || 0) +
      Number(statusTotals.rejected || 0) +
      Number(statusTotals.hidden || 0);

    const totalEvents = Math.max(
      0,
      Number(statistics.totalEvents || 0) - completedRejectedCount
    );

    return json({ ...statistics, totalEvents, statusTotals });
  } catch (error) {
    console.error("Admin location stats API error:", error);
    return json({ error: "Terjadi kesalahan pada server." }, 500);
  }
}
