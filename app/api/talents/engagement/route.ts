import { createHash, createHmac, randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const USER_COOKIE_NAME = "ngipen_session";
const ADMIN_COOKIE_NAME = "ngipen_admin_session";
const GUEST_COOKIE_NAME = "ngipen_talent_visitor";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HASH_PATTERN = /^[a-f0-9]{64}$/i;

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Konfigurasi Supabase server belum lengkap.");
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function visitorHash(token: string) {
  const secret = process.env.TALENT_GUEST_COOKIE_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Secret cookie pengunjung belum dikonfigurasi.");
  return createHmac("sha256", secret).update(token).digest("hex");
}

function json(data: object, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set("Cache-Control", "no-store, no-cache, max-age=0, must-revalidate");
  response.headers.set("CDN-Cache-Control", "no-store");
  response.headers.set("Vercel-CDN-Cache-Control", "no-store");
  return response;
}

async function getIdentity(request: NextRequest, supabase: ReturnType<typeof getSupabase>) {
  const adminToken = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (adminToken) {
    const { data, error } = await supabase.from("admin_sessions")
      .select("token_hash").eq("token_hash", hashToken(adminToken))
      .gt("expires_at", new Date().toISOString()).maybeSingle();
    if (error) throw new Error("Gagal memverifikasi sesi admin.");
    if (data) return { kind: "admin" as const, userId: null, visitorHash: null, newGuestToken: null };
  }

  const userToken = request.cookies.get(USER_COOKIE_NAME)?.value;
  if (userToken) {
    const { data, error } = await supabase.from("ngipen_sessions")
      .select("user_id").eq("token_hash", hashToken(userToken))
      .gt("expires_at", new Date().toISOString()).maybeSingle();
    if (error) throw new Error("Gagal memverifikasi sesi pengguna.");
    if (data?.user_id) return { kind: "user" as const, userId: data.user_id as string, visitorHash: null, newGuestToken: null };
  }

  const existingGuestToken = request.cookies.get(GUEST_COOKIE_NAME)?.value;
  const guestToken = existingGuestToken && /^[a-f0-9]{64}$/i.test(existingGuestToken)
    ? existingGuestToken
    : randomBytes(32).toString("hex");
  return {
    kind: "guest" as const,
    userId: null,
    visitorHash: visitorHash(guestToken),
    newGuestToken: existingGuestToken === guestToken ? null : guestToken,
  };
}

function attachGuestCookie(response: NextResponse, token: string | null) {
  if (token) {
    response.cookies.set(GUEST_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return response;
}

export async function POST(request: NextRequest) {
  try {
    if (request.headers.get("origin") !== request.nextUrl.origin) {
      return json({ error: "Permintaan tidak diizinkan." }, 403);
    }

    const body = await request.json();
    const talentId = typeof body?.talent_id === "string" ? body.talent_id : "";
    const action = body?.action;
    if (!UUID_PATTERN.test(talentId) || !["view", "like"].includes(action)) {
      return json({ error: "Permintaan engagement tidak valid." }, 400);
    }

    const supabase = getSupabase();
    const identity = await getIdentity(request, supabase);

    const { data: talent, error: talentError } = await supabase.from("talents")
      .select("id,views_count,likes_count,is_active").eq("id", talentId).eq("is_active", true).maybeSingle();
    if (talentError) throw talentError;
    if (!talent) return json({ error: "Talent tidak ditemukan." }, 404);

    if (action === "view") {
      if (identity.kind === "admin") {
        return json({
          success: true, recorded: false, views_count: Number(talent.views_count || 0),
          likes_count: Number(talent.likes_count || 0), liked: false, canLike: false,
        });
      }

      const { data, error } = await supabase.rpc("ngipen_record_talent_view", {
        p_talent_id: talentId,
        p_user_id: identity.userId,
        p_visitor_hash: identity.visitorHash,
      });
      if (error) throw error;

      const { data: latest, error: latestError } = await supabase.from("talents")
        .select("views_count,likes_count").eq("id", talentId).maybeSingle();
      if (latestError) throw latestError;

      let liked = false;
      if (identity.userId) {
        const { data: likeRow, error: likeError } = await supabase.from("talent_likes")
          .select("id").eq("talent_id", talentId).eq("user_id", identity.userId).maybeSingle();
        if (likeError) throw likeError;
        liked = Boolean(likeRow);
      }

      const response = json({
        success: true,
        recorded: data === true,
        views_count: Number(latest?.views_count || 0),
        likes_count: Number(latest?.likes_count || 0),
        liked,
        canLike: identity.kind === "user",
      });
      return attachGuestCookie(response, identity.newGuestToken);
    }

    if (identity.kind !== "user" || !identity.userId) {
      return json({ error: identity.kind === "admin" ? "Admin tidak dapat memberi like." : "Login sebagai User untuk memberi like." }, 403);
    }

    if (typeof body.liked !== "boolean") return json({ error: "Status like tidak valid." }, 400);

    if (body.liked) {
      const { error } = await supabase.from("talent_likes").upsert(
        { talent_id: talentId, user_id: identity.userId },
        { onConflict: "talent_id,user_id", ignoreDuplicates: true },
      );
      if (error) throw error;
    } else {
      const { error } = await supabase.from("talent_likes")
        .delete().eq("talent_id", talentId).eq("user_id", identity.userId);
      if (error) throw error;
    }

    const { data: latest, error: latestError } = await supabase.from("talents")
      .select("views_count,likes_count").eq("id", talentId).maybeSingle();
    if (latestError) throw latestError;

    return json({
      success: true,
      liked: body.liked,
      views_count: Number(latest?.views_count || 0),
      likes_count: Number(latest?.likes_count || 0),
      canLike: true,
    });
  } catch (error) {
    console.error("Talent engagement failed:", error);
    return json({ error: "Gagal memproses views atau likes talent." }, 500);
  }
}
