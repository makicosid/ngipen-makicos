import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADMIN_COOKIE_NAME = "ngipen_admin_session";

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Konfigurasi Supabase server belum lengkap.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function json(data: object, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function isAdminAuthenticated(request: NextRequest) {
  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;

  const { data, error } = await getSupabaseAdmin()
    .from("admin_sessions")
    .select("token_hash")
    .eq("token_hash", hashToken(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  return !error && Boolean(data);
}

export async function GET(request: NextRequest) {
  try {
    if (!(await isAdminAuthenticated(request))) {
      return json({ error: "Sesi admin tidak valid. Silakan login kembali." }, 401);
    }

    const supabase = getSupabaseAdmin();

    const [usersResult, membersResult, supportersResult] = await Promise.all([
      supabase.from("users").select("id", { count: "exact", head: true }),
      supabase.from("users").select("id", { count: "exact", head: true }).eq("is_makicos_member", true),
      supabase
        .from("user_profile_titles")
        .select("user_id,profile_titles!inner(title_key)", { count: "exact", head: true })
        .eq("profile_titles.title_key", "top_supporter"),
    ]);

    if (usersResult.error || membersResult.error || supportersResult.error) {
      console.error("Admin user summary query error:", {
        users: usersResult.error,
        members: membersResult.error,
        supporters: supportersResult.error,
      });
      return json({ error: "Gagal mengambil ringkasan statistik pengguna." }, 500);
    }

    return json({
      success: true,
      summary: {
        totalUsers: usersResult.count ?? 0,
        memberUsers: membersResult.count ?? 0,
        topSupporterUsers: supportersResult.count ?? 0,
      },
    });
  } catch (error) {
    console.error("Admin user summary API error:", error);
    return json({
      error: error instanceof Error ? error.message : "Terjadi kesalahan server.",
    }, 500);
  }
}
