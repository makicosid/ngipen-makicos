"use client";

import { useEffect, useState } from "react";

type AnnouncementSettings = {
  title: string;
  message: string;
  button_text: string;
  button_url: string;
};

export default function AnnouncementPopup() {
  const [settings, setSettings] = useState<AnnouncementSettings | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadAnnouncement() {
      try {
        const response = await fetch("/api/announcement", {
          method: "GET",
          cache: "no-store",
        });
        if (!response.ok) return;

        const data = await response.json();
        if (!active || !data?.visible || !data?.settings) return;

        setSettings(data.settings);
        setVisible(true);
      } catch (error) {
        console.error("Gagal memuat Popup Announcement:", error);
      }
    }

    void loadAnnouncement();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!visible) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVisible(false);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [visible]);

  if (!visible || !settings) return null;

  return (
    <div
      className="fixed inset-0 z-[250] flex items-center justify-center overflow-y-auto bg-black/65 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setVisible(false);
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="ngipen-announcement-title"
        className="relative my-auto w-full max-w-md overflow-hidden rounded-3xl border border-white/70 bg-white text-gray-800 shadow-2xl dark:border-gray-700 dark:bg-[#191919] dark:text-gray-100"
      >
        <div className="h-2 w-full bg-gradient-to-r from-red-800 via-red-500 to-amber-400" />
        <button
          type="button"
          onClick={() => setVisible(false)}
          aria-label="Tutup pengumuman"
          className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 text-2xl leading-none text-gray-500 transition hover:bg-red-50 hover:text-red-700 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-red-950"
        >
          ×
        </button>

        <div className="px-6 pb-6 pt-8 text-center sm:px-8 sm:pb-8">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-red-50 text-3xl text-red-600 dark:bg-red-950/50">
            ♥
          </div>
          <p className="mt-5 text-[10px] font-black uppercase tracking-[0.24em] text-red-600 dark:text-red-400">
            NGIPEN · MAKICOS.ID
          </p>
          <h2
            id="ngipen-announcement-title"
            className="mt-2 text-2xl font-black leading-tight text-gray-900 dark:text-white sm:text-3xl"
          >
            {settings.title}
          </h2>
          <div className="mx-auto mt-4 h-1 w-16 rounded-full bg-gradient-to-r from-red-700 to-amber-400" />
          <p className="mt-5 whitespace-pre-line text-sm leading-7 text-gray-600 dark:text-gray-300">
            {settings.message}
          </p>

          <a
            href={settings.button_url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-7 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-black tracking-[0.12em] text-white shadow-lg shadow-red-600/20 transition hover:-translate-y-0.5 hover:bg-red-700 focus:outline-none focus:ring-4 focus:ring-red-300 dark:focus:ring-red-900"
          >
            ♥ <span>{settings.button_text}</span>
          </a>
          <button
            type="button"
            onClick={() => setVisible(false)}
            className="mt-3 w-full rounded-xl px-4 py-2.5 text-xs font-semibold text-gray-500 transition hover:bg-gray-100 hover:text-gray-800 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white"
          >
            Nanti saja
          </button>
        </div>
      </section>
    </div>
  );
}
