"use client";

import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";

const PROVINCES = [
  "Aceh", "Sumatera Utara", "Sumatera Barat", "Riau", "Jambi", "Sumatera Selatan",
  "Bengkulu", "Lampung", "Kepulauan Bangka Belitung", "Kepulauan Riau", "DKI Jakarta",
  "Jawa Barat", "Jawa Tengah", "DI Yogyakarta", "Jawa Timur", "Banten", "Bali",
  "Nusa Tenggara Barat", "Nusa Tenggara Timur", "Kalimantan Barat", "Kalimantan Tengah",
  "Kalimantan Selatan", "Kalimantan Timur", "Kalimantan Utara", "Sulawesi Utara",
  "Sulawesi Tengah", "Sulawesi Selatan", "Sulawesi Tenggara", "Gorontalo",
  "Sulawesi Barat", "Maluku", "Maluku Utara", "Papua", "Papua Barat", "Papua Selatan",
  "Papua Tengah", "Papua Pegunungan", "Papua Barat Daya",
];
const CATEGORIES = ["Cosplay", "Performance", "Pefomance", "Market", "Game", "Comic", "Roleplay"];

type FormValues = {
  title: string;
  description: string;
  province: string;
  city: string;
  venue_address: string;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  ticket_type: "Gratis" | "Berbayar";
  ticket_url: string;
  registration_url: string;
  social_link: string;
};

const INITIAL: FormValues = {
  title: "",
  description: "",
  province: "",
  city: "",
  venue_address: "",
  start_date: "",
  end_date: "",
  start_time: "09:00",
  end_time: "18:00",
  ticket_type: "Gratis",
  ticket_url: "",
  registration_url: "",
  social_link: "",
};

const fieldClass = "w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100 dark:border-gray-700 dark:bg-gray-950 dark:focus:ring-red-950";
const labelClass = "mb-2 block text-sm font-semibold text-gray-700 dark:text-gray-200";

export default function AdminEventUploadPage() {
  const [authorized, setAuthorized] = useState(false);
  const [checking, setChecking] = useState(true);
  const [form, setForm] = useState<FormValues>(INITIAL);
  const [categories, setCategories] = useState<string[]>(["Cosplay"]);
  const [poster, setPoster] = useState<File | null>(null);
  const [posterPreview, setPosterPreview] = useState("");
  const [posterError, setPosterError] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/events/create", { method: "GET", credentials: "include", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Sesi Admin tidak valid. Silakan login kembali melalui Panel Admin.");
        if (active) setAuthorized(true);
      })
      .catch((err) => { if (active) setError(err.message || "Tidak dapat memeriksa akses Admin."); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => () => {
    if (posterPreview) URL.revokeObjectURL(posterPreview);
  }, [posterPreview]);

  const canSubmit = useMemo(() => authorized && !checking && !saving, [authorized, checking, saving]);

  const updateField = (key: keyof FormValues, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handlePosterChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    setPosterError("");
    setPoster(null);
    setPosterPreview("");
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setPosterError("Format poster harus JPG, PNG, atau WebP.");
      event.target.value = "";
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setPosterError("Ukuran poster maksimal 3 MB.");
      event.target.value = "";
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const ratio = image.width / image.height;
      const valid = [3 / 4, 1, 4 / 5, 9 / 16].some((allowed) => Math.abs(ratio - allowed) <= 0.02);
      if (!valid) {
        setPosterError("Rasio poster harus 3:4, 1:1, 4:5, atau 9:16.");
        URL.revokeObjectURL(previewUrl);
        return;
      }
      setPoster(file);
      setPosterPreview(previewUrl);
    };
    image.onerror = () => {
      setPosterError("Gambar tidak dapat dibaca.");
      URL.revokeObjectURL(previewUrl);
    };
    image.src = previewUrl;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!poster) {
      setPosterError("Poster event wajib diunggah.");
      return;
    }
    if (categories.length === 0) {
      setError("Pilih minimal satu kategori.");
      return;
    }
    if (form.ticket_type === "Berbayar" && !form.ticket_url.trim()) {
      setError("Link tiket wajib untuk event berbayar.");
      return;
    }

    const payload = new FormData();
    Object.entries(form).forEach(([key, value]) => payload.append(key, value));
    payload.append("categories", JSON.stringify(categories));
    payload.append("poster", poster);

    setSaving(true);
    try {
      const response = await fetch("/api/admin/events/create", {
        method: "POST",
        credentials: "include",
        body: payload,
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || "Gagal menyimpan event.");
      setSuccess("Event berhasil dipublikasikan dan langsung berstatus Approved.");
      setForm(INITIAL);
      setCategories(["Cosplay"]);
      setPoster(null);
      setPosterPreview("");
      const input = document.getElementById("admin-event-poster") as HTMLInputElement | null;
      if (input) input.value = "";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan saat menyimpan event.");
    } finally {
      setSaving(false);
    }
  };

  if (checking) {
    return <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 dark:bg-gray-950"><p className="text-sm text-gray-500">Memeriksa sesi Admin…</p></main>;
  }

  if (!authorized) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-gray-50 px-4 dark:bg-gray-950">
        <section className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm dark:border-gray-800 dark:bg-gray-900">
          <h1 className="text-xl font-black">Akses Admin diperlukan</h1>
          <p className="mt-2 text-sm text-gray-500">{error || "Silakan login kembali melalui Panel Admin."}</p>
          <a href="/" className="mt-5 inline-flex rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white">Kembali ke NGIPEN</a>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50 px-4 py-8 text-gray-900 dark:bg-gray-950 dark:text-gray-100 sm:py-12">
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-black tracking-[0.2em] text-red-600">NGIPEN ADMIN</p>
            <h1 className="mt-2 text-2xl font-black sm:text-3xl">Upload Poster Event</h1>
            <p className="mt-1 text-sm text-gray-500">Publikasikan event resmi tanpa melalui antrean moderasi Users.</p>
          </div>
          <a href="/" className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-bold hover:border-red-300 dark:border-gray-700 dark:bg-gray-900">← Kembali</a>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 rounded-3xl border border-gray-200 bg-white p-5 shadow-sm dark:border-gray-800 dark:bg-gray-900 sm:p-8">
          <div>
            <label className={labelClass} htmlFor="admin-event-title">Nama Event *</label>
            <input id="admin-event-title" className={fieldClass} required minLength={3} maxLength={150} value={form.title} onChange={(e) => updateField("title", e.target.value)} placeholder="Masukkan nama event" />
          </div>

          <div>
            <label className={labelClass} htmlFor="admin-event-description">Deskripsi Event *</label>
            <textarea id="admin-event-description" className={fieldClass} required minLength={20} maxLength={5000} rows={5} value={form.description} onChange={(e) => updateField("description", e.target.value)} placeholder="Jelaskan informasi event secara lengkap" />
          </div>

          <div>
            <p className={labelClass}>Kategori Event *</p>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((category) => (
                <label key={category} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium ${categories.includes(category) ? "border-red-500 bg-red-50 text-red-700 dark:bg-red-950/30 dark:text-red-300" : "border-gray-200 dark:border-gray-700"}`}>
                  <input type="checkbox" checked={categories.includes(category)} onChange={(e) => setCategories((current) => e.target.checked ? [...current, category] : current.filter((item) => item !== category))} />
                  {category}
                </label>
              ))}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="admin-event-province">Provinsi *</label>
              <select id="admin-event-province" className={fieldClass} required value={form.province} onChange={(e) => updateField("province", e.target.value)}>
                <option value="">Pilih provinsi</option>
                {PROVINCES.map((province) => <option key={province} value={province}>{province}</option>)}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="admin-event-city">Kota/Kabupaten *</label>
              <input id="admin-event-city" className={fieldClass} required maxLength={100} value={form.city} onChange={(e) => updateField("city", e.target.value)} placeholder="Contoh: Jakarta Selatan" />
            </div>
          </div>

          <div>
            <label className={labelClass} htmlFor="admin-event-venue">Tempat / Alamat Event *</label>
            <input id="admin-event-venue" className={fieldClass} required maxLength={300} value={form.venue_address} onChange={(e) => updateField("venue_address", e.target.value)} placeholder="Nama gedung dan alamat acara" />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="admin-event-start-date">Tanggal Mulai *</label>
              <input id="admin-event-start-date" type="date" className={fieldClass} required value={form.start_date} onChange={(e) => updateField("start_date", e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="admin-event-end-date">Tanggal Selesai *</label>
              <input id="admin-event-end-date" type="date" className={fieldClass} required min={form.start_date || undefined} value={form.end_date} onChange={(e) => updateField("end_date", e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="admin-event-start-time">Jam Mulai *</label>
              <input id="admin-event-start-time" type="time" className={fieldClass} required value={form.start_time} onChange={(e) => updateField("start_time", e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="admin-event-end-time">Jam Selesai *</label>
              <input id="admin-event-end-time" type="time" className={fieldClass} required value={form.end_time} onChange={(e) => updateField("end_time", e.target.value)} />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="admin-event-ticket-type">Jenis Tiket *</label>
              <select id="admin-event-ticket-type" className={fieldClass} value={form.ticket_type} onChange={(e) => updateField("ticket_type", e.target.value)}>
                <option value="Gratis">Gratis</option>
                <option value="Berbayar">Berbayar</option>
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="admin-event-ticket-url">Link Tiket {form.ticket_type === "Berbayar" ? "*" : "(Opsional)"}</label>
              <input id="admin-event-ticket-url" type="url" className={fieldClass} required={form.ticket_type === "Berbayar"} value={form.ticket_url} onChange={(e) => updateField("ticket_url", e.target.value)} placeholder="https://" />
            </div>
            <div>
              <label className={labelClass} htmlFor="admin-event-registration-url">Link Pendaftaran (Opsional)</label>
              <input id="admin-event-registration-url" type="url" className={fieldClass} value={form.registration_url} onChange={(e) => updateField("registration_url", e.target.value)} placeholder="https://" />
            </div>
            <div>
              <label className={labelClass} htmlFor="admin-event-social-link">Link Media Sosial (Opsional)</label>
              <input id="admin-event-social-link" type="url" className={fieldClass} value={form.social_link} onChange={(e) => updateField("social_link", e.target.value)} placeholder="https://" />
            </div>
          </div>

          <div>
            <label className={labelClass} htmlFor="admin-event-poster">Poster Event *</label>
            <input id="admin-event-poster" type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePosterChange} className="block w-full rounded-xl border border-dashed border-gray-300 p-4 text-sm dark:border-gray-700" />
            <p className="mt-2 text-xs text-gray-500">JPG, PNG, WebP · Maksimal 3 MB · Rasio 3:4, 1:1, 4:5, atau 9:16</p>
            {posterError && <p className="mt-2 text-sm font-semibold text-red-600">{posterError}</p>}
            {posterPreview && <div className="mt-4 max-w-xs overflow-hidden rounded-2xl border border-gray-200 dark:border-gray-700"><img src={posterPreview} alt="Preview poster event" className="h-auto w-full object-contain" /></div>}
          </div>

          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</p>}
          {success && <p role="status" className="rounded-xl bg-green-50 p-3 text-sm font-medium text-green-700 dark:bg-green-950/30 dark:text-green-300">{success}</p>}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-gray-100 pt-5 dark:border-gray-800">
            <a href="/" className="rounded-xl px-4 py-3 text-sm font-bold text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">Batal</a>
            <button type="submit" disabled={!canSubmit} className="rounded-xl bg-red-600 px-6 py-3 text-sm font-black text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? "Menyimpan…" : "Publikasikan Event"}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
