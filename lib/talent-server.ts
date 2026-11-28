import { createClient } from "@supabase/supabase-js";
import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";

export const TALENT_BUCKET = "talent-assets";
export const ADMIN_COOKIE_NAME = "ngipen_admin_session";

export function getTalentSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Konfigurasi Supabase server belum lengkap.");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function talentJson(data: object, status = 200) {
  const response = NextResponse.json(data, { status });
  response.headers.set("Cache-Control", "no-store, no-cache, max-age=0, must-revalidate");
  response.headers.set("CDN-Cache-Control", "no-store");
  response.headers.set("Vercel-CDN-Cache-Control", "no-store");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("Expires", "0");
  return response;
}

export async function requireTalentAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
  if (!token) return false;
  const supabase = getTalentSupabase();
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const { data, error } = await supabase
    .from("admin_sessions")
    .select("token_hash")
    .eq("token_hash", tokenHash)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error("Gagal memverifikasi sesi admin.");
  return Boolean(data);
}

export async function signTalentPath(path: string | null, expiresIn = 120) {
  if (!path) return null;
  const { data, error } = await getTalentSupabase()
    .storage.from(TALENT_BUCKET).createSignedUrl(path, expiresIn);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function drainTalentAssetCleanup() {
  const supabase = getTalentSupabase();
  const { data: jobs, error } = await supabase
    .from("talent_asset_cleanup")
    .select("id,storage_path,retry_count")
    .is("processed_at", null)
    .order("created_at", { ascending: true })
    .limit(50);
  if (error || !jobs?.length) return;
  for (const job of jobs) {
    const { error: removeError } = await supabase.storage
      .from(TALENT_BUCKET).remove([job.storage_path]);
    if (removeError) {
      await supabase.from("talent_asset_cleanup")
        .update({ retry_count: job.retry_count + 1, last_error: removeError.message })
        .eq("id", job.id);
      continue;
    }
    await supabase.from("talent_asset_cleanup")
      .update({ processed_at: new Date().toISOString(), last_error: null })
      .eq("id", job.id);
  }
}
