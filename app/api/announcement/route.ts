import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  getSupabaseAdmin,
  isSameOrigin,
  requireAdmin,
} from "../../../lib/server/admin-push";

export const runtime = "nodejs";

const SETTINGS_COLUMNS =
  "id, is_enabled, title, message, button_text, button_url, updated_at";

function json(data: object, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set("Cache-Control", "no-store, max-age=0");
  return response;
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function hasValidUserSession(request: NextRequest) {
  const token = request.cookies.get("ngipen_session")?.value;
  if (!token) return false;

  const { data, error } = await getSupabaseAdmin()
    .from("ngipen_sessions")
    .select("user_id")
    .eq("token_hash", hashToken(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  return !error && !!data;
}

export async function GET(request: NextRequest) {
  try {
    const adminSupabase = await requireAdmin(request);
    const isAdmin = !!adminSupabase;
    const isUser = !isAdmin && (await hasValidUserSession(request));
    const supabase = adminSupabase || getSupabaseAdmin();

    const { data, error } = await supabase
      .from("ngipen_announcement_settings")
      .select(SETTINGS_COLUMNS)
      .eq("id", 1)
      .maybeSingle();

    if (error) {
      console.error("Announcement settings read error:", error);
      return json({ error: "Gagal mengambil pengaturan pengumuman." }, 500);
    }

    if (!data) {
      return json(
        { error: "Pengaturan pengumuman belum tersedia. Jalankan SQL Popup Announcement terlebih dahulu." },
        503
      );
    }

    const isGuest = !isAdmin && !isUser;
    return json({
      visible: isGuest && data.is_enabled === true,
      settings: data,
    });
  } catch (error) {
    console.error("Announcement GET error:", error);
    return json({ error: "Terjadi kesalahan server." }, 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    if (!isSameOrigin(request)) {
      return json({ error: "Permintaan tidak diizinkan." }, 403);
    }

    const supabase = await requireAdmin(request);
    if (!supabase) {
      return json({ error: "Sesi admin tidak valid. Silakan login kembali." }, 401);
    }

    const body = await request.json();
    const isEnabled = body?.is_enabled;
    const title = typeof body?.title === "string" ? body.title.trim() : "";
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const buttonText =
      typeof body?.button_text === "string" ? body.button_text.trim() : "";
    const buttonUrl =
      typeof body?.button_url === "string" ? body.button_url.trim() : "";

    if (typeof isEnabled !== "boolean") {
      return json({ error: "Status ON/OFF tidak valid." }, 400);
    }
    if (!title || title.length > 100) {
      return json({ error: "Judul wajib diisi (maksimal 100 karakter)." }, 400);
    }
    if (!message || message.length > 1200) {
      return json({ error: "Isi pengumuman wajib diisi (maksimal 1.200 karakter)." }, 400);
    }
    if (!buttonText || buttonText.length > 40) {
      return json({ error: "Teks tombol wajib diisi (maksimal 40 karakter)." }, 400);
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(buttonUrl);
    } catch {
      return json({ error: "URL tombol tidak valid." }, 400);
    }
    if (parsedUrl.protocol !== "https:") {
      return json({ error: "URL tombol harus menggunakan HTTPS." }, 400);
    }

    const { data, error } = await supabase
      .from("ngipen_announcement_settings")
      .update({
        is_enabled: isEnabled,
        title,
        message,
        button_text: buttonText,
        button_url: parsedUrl.toString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", 1)
      .select(SETTINGS_COLUMNS)
      .single();

    if (error || !data) {
      console.error("Announcement settings update error:", error);
      return json({ error: "Gagal menyimpan pengaturan pengumuman." }, 500);
    }

    return json({ success: true, settings: data });
  } catch (error) {
    console.error("Announcement PATCH error:", error);
    return json({ error: "Terjadi kesalahan server." }, 500);
  }
}
