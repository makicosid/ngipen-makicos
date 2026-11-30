"use client";

import { useEffect, useState } from "react";

type Settings = {
  is_enabled: boolean;
  title: string;
  message: string;
  button_text: string;
  button_url: string;
  updated_at?: string;
};

const DEFAULT_SETTINGS: Settings = {
  is_enabled: true,
  title: "Bantu NGIPEN Terus Berkembang!",
  message:
    "NGIPEN hadir untuk membantu kamu menemukan informasi dan jadwal event jejepangan dari berbagai daerah di Indonesia. Dukunganmu melalui MAKICOS ID membantu kami menjaga website ini tetap berjalan, mengembangkan fitur, dan memperluas informasi event agar semakin banyak komunitas dapat terhubung.\n\nJika NGIPEN bermanfaat untukmu, yuk ikut mendukung perjalanannya!",
  button_text: "SUPPORT US",
  button_url: "https://trakteer.id/makicos.id/tip",
};

export default function AdminAnnouncementPanel() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    let active = true;

    async function loadSettings() {
      try {
        const response = await fetch("/api/announcement", {
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data?.error || "Gagal mengambil pengaturan popup.");
        }
        if (active && data?.settings) {
          setSettings({
            is_enabled: data.settings.is_enabled === true,
            title: data.settings.title || DEFAULT_SETTINGS.title,
            message: data.settings.message || DEFAULT_SETTINGS.message,
            button_text: data.settings.button_text || DEFAULT_SETTINGS.button_text,
            button_url: data.settings.button_url || DEFAULT_SETTINGS.button_url,
            updated_at: data.settings.updated_at,
          });
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Gagal mengambil pengaturan popup."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadSettings();
    return () => {
      active = false;
    };
  }, []);

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
    setSuccess("");
  }

  async function saveSettings() {
    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/announcement", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || "Gagal menyimpan pengaturan popup.");
      }

      setSettings({
        ...data.settings,
        updated_at: data.settings.updated_at,
      });
      setSuccess("Pengaturan Popup Announcement berhasil disimpan.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Gagal menyimpan pengaturan popup."
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-5 space-y-5 rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-950 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-black">Popup Announcement</h3>
          <p className="mt-1 max-w-2xl text-sm text-gray-500 dark:text-gray-400">
            Kelola pengumuman dukungan MAKICOS ID yang ditampilkan kepada pengunjung Guest NGIPEN.
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1.5 text-xs font-black ${settings.is_enabled ? "bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-300" : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"}`}
        >
          {settings.is_enabled ? "POPUP ON" : "POPUP OFF"}
        </span>
      </div>

      {loading ? (
        <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500 dark:bg-gray-900">
          Memuat pengaturan...
        </p>
      ) : (
        <>
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-gray-200 p-4 dark:border-gray-800">
            <span>
              <span className="block text-sm font-bold">Aktifkan Popup Announcement</span>
              <span className="mt-1 block text-xs text-gray-500 dark:text-gray-400">
                Jika OFF, popup tidak akan ditampilkan kepada Guest.
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.is_enabled}
              onChange={(event) => update("is_enabled", event.target.checked)}
              className="h-5 w-5 accent-red-600"
            />
          </label>

          <div className="grid gap-4">
            <label className="block text-sm font-bold">
              Judul Popup
              <input
                value={settings.title}
                maxLength={100}
                onChange={(event) => update("title", event.target.value)}
                className="mt-2 w-full rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm font-normal outline-none focus:border-red-500 dark:border-gray-700"
              />
            </label>

            <label className="block text-sm font-bold">
              Isi Pengumuman
              <textarea
                value={settings.message}
                maxLength={1200}
                rows={6}
                onChange={(event) => update("message", event.target.value)}
                className="mt-2 w-full resize-y rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm font-normal leading-relaxed outline-none focus:border-red-500 dark:border-gray-700"
              />
              <span className="mt-1 block text-right text-xs font-normal text-gray-400">
                {settings.message.length}/1200 karakter
              </span>
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-bold">
                Teks Tombol
                <input
                  value={settings.button_text}
                  maxLength={40}
                  onChange={(event) => update("button_text", event.target.value)}
                  className="mt-2 w-full rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm font-normal outline-none focus:border-red-500 dark:border-gray-700"
                />
              </label>
              <label className="block text-sm font-bold">
                URL Tombol
                <input
                  type="url"
                  value={settings.button_url}
                  onChange={(event) => update("button_url", event.target.value)}
                  className="mt-2 w-full rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm font-normal outline-none focus:border-red-500 dark:border-gray-700"
                />
              </label>
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          )}
          {success && (
            <p role="status" className="rounded-xl bg-green-50 px-4 py-3 text-sm text-green-700 dark:bg-green-950/40 dark:text-green-300">
              {success}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4 dark:border-gray-800">
            <p className="text-xs text-gray-500">
              Frekuensi: setiap kunjungan halaman · Ditutup: muncul kembali setelah refresh
            </p>
            <button
              type="button"
              onClick={saveSettings}
              disabled={saving}
              className="inline-flex min-h-11 items-center justify-center rounded-xl bg-red-600 px-6 py-3 text-sm font-black text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? "Menyimpan..." : "Simpan Pengaturan"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
