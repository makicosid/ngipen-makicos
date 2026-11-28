"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

type Photo = {
  id: string;
  talent_id: string;
  sort_order: number;
  is_primary: boolean;
  preview_url: string | null;
  thumbnail_url: string | null;
};
type Talent = {
  id: string;
  name: string;
  region: string;
  talent_type: "COSPLAY" | "EVENT";
  role: string;
  photos: Photo[];
  bookings: { date: string; status: string }[];
};
type AdminTalent = Talent & { age: number; is_active: boolean };
type FormState = {
  id: string;
  name: string;
  age: string;
  region: string;
  talent_type: "COSPLAY" | "EVENT";
  role: string[];
  is_active: boolean;
};
const TALENT_ROLES = ["COSPLAYER", "MC", "JUDGES COSPLAY", "JUDGES DUBBING", "PERFORMANCE", "IDOL GRUP"] as const;
const emptyForm: FormState = {
  id: "", name: "", age: "", region: "", talent_type: "COSPLAY", role: [], is_active: true,
};


export default function TalentCosplayPage() {
  const [talents, setTalents] = useState<Talent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [regionFilter, setRegionFilter] = useState("ALL");
  const [currentPage, setCurrentPage] = useState(1);
  const TALENTS_PER_PAGE = 8;
  const [selected, setSelected] = useState<Talent | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminTalents, setAdminTalents] = useState<AdminTalent[]>([]);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [uploading, setUploading] = useState(false);
  const [selectedPhotoFiles, setSelectedPhotoFiles] = useState<File[]>([]);
  const [photoPreviews, setPhotoPreviews] = useState<{ name: string; url: string }[]>([]);
  const [bookingDate, setBookingDate] = useState("");
  const [month, setMonth] = useState(() => new Date());
  const catalogRequestId = useRef(0);
  const hasLoadedCatalog = useRef(false);
  // Prevent a successfully deleted profile from being reintroduced by a stale
  // API response during the current page session.
  const deletedTalentIds = useRef(new Set<string>());

  const loadCatalog = useCallback(async () => {
    const requestId = ++catalogRequestId.current;
    if (!hasLoadedCatalog.current) setLoading(true);
    setLoadError("");
    try {
      const response = await fetch(`/api/talents?_fresh=${Date.now()}`, {
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Cache-Control": "no-cache, no-store", "Pragma": "no-cache" },
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gagal memuat talent.");
      if (!result || !Array.isArray(result.talents)) {
        throw new Error("Format data katalog talent tidak valid.");
      }

      // Ignore older requests that finish after a newer refresh.
      if (requestId !== catalogRequestId.current) return;
      setTalents(result.talents.filter((talent: Talent) => !deletedTalentIds.current.has(talent.id)));
      hasLoadedCatalog.current = true;
      setLoadError("");
    } catch (error) {
      if (requestId !== catalogRequestId.current) return;
      // Keep the last successful catalog visible if a background refresh fails.
      // This avoids blanking the public catalog during temporary API/network errors.
      setLoadError(error instanceof Error ? error.message : "Gagal memuat talent.");
    } finally {
      if (requestId === catalogRequestId.current) setLoading(false);
    }
  }, []);

  const loadAdmin = useCallback(async () => {
    const response = await fetch("/api/talents?admin=1", { cache: "no-store", credentials: "include" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Gagal memuat panel admin.");
    setAdminTalents(result.talents || []);
  }, []);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("ngipen_theme");
    document.documentElement.classList.toggle("dark", savedTheme === "dark");
  }, []);

  useEffect(() => {
    const previews = selectedPhotoFiles.map((file) => ({ name: file.name, url: URL.createObjectURL(file) }));
    setPhotoPreviews(previews);
    return () => previews.forEach((preview) => URL.revokeObjectURL(preview.url));
  }, [selectedPhotoFiles]);

  useEffect(() => {
    void loadCatalog();
    let active = true;
    fetch("/api/admin-auth", { cache: "no-store", credentials: "include" })
      .then((response) => response.json())
      .then((result) => { if (active) setIsAdmin(result.authenticated === true); })
      .catch(() => { if (active) setIsAdmin(false); });

    // Refresh when the user returns to the page, without polling every 30 seconds.
    // Admin mutations still refresh immediately through the existing refresh() flow.
    const refreshCatalog = () => {
      if (document.visibilityState === "visible") void loadCatalog();
    };
    window.addEventListener("focus", refreshCatalog);
    window.addEventListener("pageshow", refreshCatalog);
    document.addEventListener("visibilitychange", refreshCatalog);

    return () => {
      active = false;
      window.removeEventListener("focus", refreshCatalog);
      window.removeEventListener("pageshow", refreshCatalog);
      document.removeEventListener("visibilitychange", refreshCatalog);
    };
  }, [loadCatalog]);

  useEffect(() => {
    if (isAdmin && adminOpen) void loadAdmin().catch((error) => setNotice(error.message));
  }, [isAdmin, adminOpen, loadAdmin]);

  const regions = useMemo(
    () => talents
      .map((talent) => talent.region)
      .filter((region, index, allRegions) => allRegions.indexOf(region) === index)
      .sort((a, b) => a.localeCompare(b)),
    [talents],
  );
  const filtered = useMemo(() => talents.filter((talent) => {
    const matchesSearch = [talent.name, talent.role, talent.region].join(" ").toLowerCase().includes(search.toLowerCase());
    return matchesSearch && (typeFilter === "ALL" || talent.talent_type === typeFilter) &&
      (regionFilter === "ALL" || talent.region === regionFilter);
  }), [talents, search, typeFilter, regionFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / TALENTS_PER_PAGE));
  const paginatedTalents = useMemo(
    () => filtered.slice((currentPage - 1) * TALENTS_PER_PAGE, currentPage * TALENTS_PER_PAGE),
    [filtered, currentPage],
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [search, typeFilter, regionFilter]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const openTalentDetail = async (talent: Talent) => {
    try {
      const response = await fetch("/api/talents?detail=" + encodeURIComponent(talent.id), {
        cache: "no-store",
        credentials: "same-origin",
      });
      const result = await response.json();
      if (!response.ok || !Array.isArray(result.talents) || !result.talents[0]) {
        throw new Error(result.error || "Gagal memuat foto talent.");
      }
      setSelected(result.talents[0] as Talent);
      setMonth(new Date());
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Gagal memuat detail talent.");
    }
  };

  const refresh = async () => {
    await loadCatalog();
    if (isAdmin && adminOpen) await loadAdmin();
  };

  const saveTalent = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setNotice("");
    try {
      const payload = {
        name: form.name,
        age: Number(form.age),
        region: form.region,
        talent_type: form.talent_type,
        role: form.role.join(", "),
        is_active: form.is_active,
      };
      const response = await fetch("/api/talents", {
        method: form.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form.id ? { ...payload, id: form.id } : payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gagal menyimpan talent.");

      const savedTalentId = form.id || result.talent?.id;
      if (selectedPhotoFiles.length && savedTalentId) {
        const uploaded = await uploadPhotos(savedTalentId, selectedPhotoFiles);
        if (uploaded !== selectedPhotoFiles.length) {
          setSelectedPhotoFiles((current) => current.slice(uploaded));
          throw new Error("Profil tersimpan dan " + uploaded + " dari " + selectedPhotoFiles.length + " foto berhasil diunggah. File yang belum berhasil tetap dipilih agar bisa dicoba kembali.");
        }
      }

      setForm(emptyForm);
      setSelectedPhotoFiles([]);
      setNotice("Data talent dan seluruh foto berhasil disimpan.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Gagal menyimpan talent.");
    } finally {
      setSaving(false);
    }
  };

  const uploadPhotos = async (talentId: string, files: File[]) => {
    if (!files.length) return 0;
    setUploading(true);
    setNotice("");
    let uploaded = 0;
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const data = new FormData();
        data.set("talent_id", talentId);
        data.set("file", file);
        const response = await fetch("/api/admin/talents/photos", { method: "POST", credentials: "include", body: data });
        const result = await response.json();
        if (!response.ok) {
          setNotice("Upload foto " + (index + 1) + " dari " + files.length + " gagal: " + (result.error || "Terjadi kesalahan."));
          break;
        }
        uploaded += 1;
        setNotice("Mengunggah foto " + uploaded + " dari " + files.length + "...");
      }
      return uploaded;
    } finally {
      setUploading(false);
      if (uploaded > 0) await refresh();
    }
  };

  const toggleTalentActive = async (talent: AdminTalent) => {
    const nextActive = !talent.is_active;
    try {
      const response = await fetch("/api/talents", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: talent.id, is_active: nextActive }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gagal mengubah status talent.");
      setAdminTalents((current) => current.map((item) =>
        item.id === talent.id ? { ...item, is_active: nextActive } : item
      ));
      setNotice(nextActive
        ? "Talent diaktifkan dan akan ditampilkan di katalog publik."
        : "Talent dinonaktifkan dan disembunyikan dari katalog publik.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Gagal mengubah status talent.");
    }
  };

  const deleteTalent = async (id: string) => {
    if (!window.confirm("Hapus talent ini beserta foto dan catatan booking-nya?")) return;
    const response = await fetch(`/api/talents?id=${encodeURIComponent(id)}`, {
      method: "DELETE", credentials: "include",
    });
    const result = await response.json();
    setNotice(response.ok ? (result.warning || "Talent berhasil dihapus.") : result.error || "Gagal menghapus talent.");
    if (response.ok) {
      // Remove the card immediately after the server confirms deletion.
      // Keep a session-level tombstone so a stale API response cannot bring it back.
      deletedTalentIds.current.add(id);
      setTalents((current) => current.filter((talent) => talent.id !== id));
      setAdminTalents((current) => current.filter((talent) => talent.id !== id));
      if (selected?.id === id) setSelected(null);
      await refresh();
    }
  };

  const uploadPhoto = async (talentId: string, file?: File) => {
    if (!file) return;
    setUploading(true);
    setNotice("");
    try {
      const data = new FormData();
      data.set("talent_id", talentId);
      data.set("file", file);
      const response = await fetch("/api/admin/talents/photos", {
        method: "POST", credentials: "include", body: data,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gagal mengunggah foto.");
      setNotice("Foto berhasil diunggah dan diproses dengan watermark.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Gagal mengunggah foto.");
    } finally {
      setUploading(false);
    }
  };

  const deletePhoto = async (photoId: string) => {
    if (!window.confirm("Hapus foto ini?")) return;
    const response = await fetch(`/api/admin/talents/photos?id=${encodeURIComponent(photoId)}`, {
      method: "DELETE", credentials: "include",
    });
    const result = await response.json();
    setNotice(response.ok ? "Foto berhasil dihapus." : result.error || "Gagal menghapus foto.");
    if (response.ok) await refresh();
  };

  const replacePhoto = async (talentId: string, photoId: string, file?: File) => {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setNotice("Gunakan JPG, PNG, atau WebP maksimal 8 MB.");
      return;
    }
    setUploading(true);
    setNotice("Mengganti foto dan memproses watermark...");
    try {
      const data = new FormData();
      data.set("talent_id", talentId);
      data.set("replace_photo_id", photoId);
      data.set("file", file);
      const response = await fetch("/api/admin/talents/photos", {
        method: "POST", credentials: "include", body: data,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gagal mengganti foto.");
      setNotice("Foto berhasil diganti.");
      await refresh();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Gagal mengganti foto.");
    } finally {
      setUploading(false);
    }
  };

  const setBooked = async (talentId: string, date: string, booked: boolean) => {
    const endpoint = booked
      ? "/api/admin/talents/bookings"
      : `/api/admin/talents/bookings?talent_id=${encodeURIComponent(talentId)}&booking_date=${encodeURIComponent(date)}`;
    const response = await fetch(endpoint, {
      method: booked ? "POST" : "DELETE",
      credentials: "include",
      headers: booked ? { "Content-Type": "application/json" } : undefined,
      body: booked ? JSON.stringify({ talent_id: talentId, booking_date: date }) : undefined,
    });
    const result = await response.json();
    if (!response.ok) {
      setNotice(result.error || "Gagal memperbarui kalender.");
      return;
    }
    setNotice(booked ? "Tanggal ditandai booked." : "Tanggal kembali tersedia.");
    await refresh();
  };

  const selectedBookings = selected?.bookings || [];
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
  const firstWeekday = (monthStart.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const monthDays = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());

  return (
    <main className="min-h-screen bg-[#f7f7f8] text-gray-900 dark:bg-[#111318] dark:text-white">
      <header className="border-b border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-950">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4">
          <a href="/" className="flex items-center gap-2 text-left">
            <img src="/ngipen-logo.png" alt="Logo NGIPEN" className="h-12 w-12 shrink-0 object-contain sm:h-14 sm:w-14" />
            <span className="min-w-0">
              <span className="block text-xl font-black tracking-wide text-red-600 sm:text-2xl">NGIPEN</span>
              <span className="hidden text-xs text-gray-500 dark:text-gray-400 sm:block">Satu hobby satu keseruan</span>
            </span>
          </a>
          <a href="/" className="rounded-full border border-gray-200 px-4 py-2 text-xs font-bold hover:border-red-500 dark:border-gray-700">← Kembali ke NGIPEN</a>
        </div>
      </header>

      <section className="relative overflow-hidden bg-[#17191f] text-white">
        <div className="absolute -right-24 -top-32 h-96 w-96 rounded-full border-[50px] border-red-600/10" />
        <div className="relative mx-auto max-w-7xl px-4 py-14 sm:py-20">
          <p className="text-xs font-black tracking-[.3em] text-red-400">MAKICOS TALENT DIRECTORY</p>
          <h1 className="mt-4 max-w-3xl text-4xl font-black leading-tight sm:text-6xl">TALENT <span className="text-red-500">COSPLAY</span></h1>
          <p className="mt-5 max-w-2xl text-sm leading-7 text-gray-300 sm:text-base">Temukan talent cosplay dan event untuk kebutuhan acara, kolaborasi, serta project kreatif bersama MAKICOS.</p>
          <div className="mt-8 flex flex-wrap gap-3 text-xs font-bold">
            <span className="rounded-full border border-white/15 bg-white/5 px-4 py-2">✦ COSPLAY TALENT</span>
            <span className="rounded-full border border-white/15 bg-white/5 px-4 py-2">✦ EVENT TALENT</span>
          </div>
        </div>
      </section>

      <section id="talent-catalog" className="mx-auto max-w-7xl scroll-mt-6 px-4 py-8 sm:py-10">
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div><p className="text-xs font-black tracking-[.2em] text-red-600">DISCOVER OUR TALENTS</p><h2 className="mt-2 text-2xl font-black sm:text-3xl">Jelajahi Talent</h2><p className="mt-1 text-sm text-gray-500">Pilih talent sesuai kebutuhan project kamu.</p></div>
          {isAdmin && <button onClick={() => setAdminOpen((open) => !open)} className="rounded-xl bg-gray-900 px-4 py-3 text-xs font-black text-white dark:bg-white dark:text-gray-900">{adminOpen ? "Tutup Panel Admin" : "Kelola Talent ↗"}</button>}
        </div>

        <div className="mb-6 grid gap-3 rounded-2xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900 md:grid-cols-[1fr_190px_210px]">
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama, role, atau wilayah..." className="min-w-0 rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm outline-none focus:border-red-500 dark:border-gray-700" />
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm dark:border-gray-700"><option value="ALL">Semua kategori</option><option value="COSPLAY">Cosplay</option><option value="EVENT">Event</option></select>
          <select value={regionFilter} onChange={(event) => setRegionFilter(event.target.value)} className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-700 dark:bg-gray-900"><option value="ALL">Semua wilayah</option>{regions.map((region) => <option key={region} value={region}>{region}</option>)}</select>
        </div>

        {notice && <div className="mb-5 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">{notice}</div>}
        {loadError && <div className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{loadError}</div>}
        {loading ? <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4 lg:gap-5">{[1,2,3,4,5,6,7,8].map((item) => <div key={item} className="h-80 animate-pulse rounded-2xl bg-gray-200 dark:bg-gray-800" />)}</div> :
          filtered.length ? <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4 lg:grid-cols-4 lg:gap-5">
              {paginatedTalents.map((talent) => {
                const cover = talent.photos.find((photo) => photo.is_primary) || talent.photos[0];
                return <article key={talent.id} className="group overflow-hidden rounded-2xl border border-gray-200 bg-white transition hover:-translate-y-1 hover:shadow-lg dark:border-gray-800 dark:bg-gray-900">
                  <button
                    type="button"
                    onClick={() => { void openTalentDetail(talent); }}
                    onContextMenu={(event) => event.preventDefault()}
                    className="block w-full text-left"
                  >
                    <div
                      className="relative aspect-[3/4] overflow-hidden bg-gray-100 dark:bg-gray-800 select-none"
                      style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" }}
                    >
                      {(cover?.thumbnail_url || cover?.preview_url) ? <img src={(cover.thumbnail_url || cover.preview_url)!} alt={talent.name} draggable={false} onDragStart={(event) => event.preventDefault()} className="h-full w-full select-none object-cover transition duration-300 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center text-5xl text-gray-300">✦</div>}
                      <span className="absolute left-2 top-2 rounded-full bg-red-600 px-2 py-1 text-[9px] font-black tracking-wider text-white md:left-3 md:top-3 md:px-3 md:text-[10px]">{talent.talent_type}</span>
                      <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-1 text-[9px] font-bold text-white md:bottom-3 md:right-3 md:px-3 md:text-[10px]">{talent.photos.length} FOTO</span>
                    </div>
                    <div className="relative min-h-[142px] p-3 pb-12 md:min-h-[174px] md:p-3 lg:min-h-[190px]">
                      <h3 className="line-clamp-2 min-h-10 pr-1 text-sm font-bold md:text-base">{talent.name}</h3>
                      <p className="mt-1 line-clamp-2 text-xs font-semibold text-red-600">{talent.role}</p>
                      <p className="mt-2 truncate text-xs text-gray-500 dark:text-gray-400">⌖ {talent.region}</p>
                      <img src="/mascots/kitsune-chan-head.png" alt="" aria-hidden="true" className="ngipen-fox-sticker pointer-events-none absolute bottom-1 right-2 h-10 w-10 object-contain drop-shadow-sm md:h-12 md:w-12" />
                    </div>
                  </button>
                  <div className="flex items-center justify-between border-t border-red-100 bg-gradient-to-r from-white via-red-50/40 to-white px-3 py-2 dark:border-red-950 dark:from-gray-900 dark:via-red-950/20 dark:to-gray-900">
                    <span className="text-[10px] font-semibold text-gray-500 md:text-xs">{talent.talent_type === "COSPLAY" ? "COSPLAY TALENT" : "EVENT TALENT"}</span>
                    <button type="button" onClick={() => { setSelected(talent); setMonth(new Date()); }} className="text-xs font-bold text-red-600">Detail ↗</button>
                  </div>
                </article>;
              })}
            </div>
            <div className="mt-7 flex flex-col items-center justify-between gap-3 sm:flex-row">
              <p className="text-xs text-gray-500">
                Menampilkan {(currentPage - 1) * TALENTS_PER_PAGE + 1}–{Math.min(currentPage * TALENTS_PER_PAGE, filtered.length)} dari {filtered.length} talent
              </p>
              <nav aria-label="Navigasi halaman katalog talent" className="flex flex-wrap items-center justify-center gap-1.5">
                <button type="button" disabled={currentPage === 1} onClick={() => { setCurrentPage((page) => Math.max(1, page - 1)); document.getElementById("talent-catalog")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700">‹ Sebelumnya</button>
                {Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => (
                  <button key={page} type="button" aria-current={currentPage === page ? "page" : undefined} onClick={() => { setCurrentPage(page); document.getElementById("talent-catalog")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className={`min-w-9 rounded-lg px-3 py-2 text-xs font-black transition ${currentPage === page ? "bg-red-600 text-white" : "border border-gray-200 text-gray-600 hover:border-red-300 hover:text-red-600 dark:border-gray-700 dark:text-gray-300"}`}>{page}</button>
                ))}
                <button type="button" disabled={currentPage === totalPages} onClick={() => { setCurrentPage((page) => Math.min(totalPages, page + 1)); document.getElementById("talent-catalog")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-700">Berikutnya ›</button>
              </nav>
              <p className="text-xs text-gray-500 sm:hidden">Halaman {currentPage} dari {totalPages}</p>
            </div>
          </> : <div className="rounded-2xl border border-dashed border-gray-300 px-5 py-16 text-center dark:border-gray-700"><p className="text-3xl">✦</p><p className="mt-3 font-bold">Belum ada talent yang ditampilkan</p><p className="mt-1 text-sm text-gray-500">Coba ubah kata kunci atau filter pencarian.</p></div>}
      </section>

      {adminOpen && isAdmin && <section className="mx-auto max-w-7xl px-4 pb-12">
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-900 sm:p-7">
          <div className="mb-6"><p className="text-xs font-black tracking-[.2em] text-red-600">ADMIN WORKSPACE</p><h2 className="mt-2 text-2xl font-black">Manajemen Talent</h2><p className="mt-1 text-sm text-gray-500">Tambah profil, kelola galeri foto, dan atur tanggal booking.</p></div>
          <form onSubmit={saveTalent} className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
            <input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nama talent" className="h-12 w-full min-w-0 self-start rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm dark:border-gray-700" />
            <input required type="number" min="1" max="120" value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} placeholder="Usia" className="h-12 w-full min-w-0 self-start rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm dark:border-gray-700" />
            <input required maxLength={150} value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} placeholder="Wilayah / kota" className="h-12 w-full min-w-0 self-start rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm dark:border-gray-700" />
            <fieldset className="min-w-0 self-start rounded-xl border border-gray-200 px-4 py-3 dark:border-gray-700">
              <legend className="px-1 text-sm font-semibold text-gray-700 dark:text-gray-200">Role / spesialisasi (pilih satu atau lebih)</legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {TALENT_ROLES.map((role) => (
                  <label key={role} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={form.role.includes(role)}
                      onChange={(e) => setForm({
                        ...form,
                        role: e.target.checked
                          ? [...form.role, role]
                          : form.role.filter((item) => item !== role),
                      })}
                    />
                    <span>{role}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <select value={form.talent_type} onChange={(e) => setForm({ ...form, talent_type: e.target.value as "COSPLAY" | "EVENT" })} className="h-12 w-full min-w-0 self-start rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-700 dark:bg-gray-900"><option value="COSPLAY">Cosplay</option><option value="EVENT">Event</option></select>
            <label className="flex min-w-0 flex-col gap-2 rounded-xl border border-dashed border-gray-300 px-4 py-3 text-sm dark:border-gray-700">
              <span className="font-bold">Foto talent (pilih hingga 4 foto, maksimal 8 MB per foto)</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={uploading} onChange={(e) => {
                const files = Array.from(e.target.files || []);
                const currentCount = form.id ? adminTalents.find((talent) => talent.id === form.id)?.photos.length || 0 : 0;
                const available = Math.max(0, 4 - currentCount);
                const validFiles = files.filter((file) => ["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 8 * 1024 * 1024);
                if (files.length > available) setNotice("Maksimal " + available + " foto lagi untuk talent ini.");
                else if (validFiles.length !== files.length) setNotice("Gunakan JPG, PNG, atau WebP dengan ukuran maksimal 8 MB per foto.");
                setSelectedPhotoFiles(validFiles.slice(0, available));
                e.currentTarget.value = "";
              }} className="min-w-0 text-xs" />
              {photoPreviews.length > 0 && <div className="flex flex-wrap gap-2">{photoPreviews.map((preview, index) => <div key={preview.name + index} className="relative h-20 w-20 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700"><img src={preview.url} alt={"Preview foto " + (index + 1)} className="h-full w-full object-cover" /><button type="button" onClick={() => setSelectedPhotoFiles((current) => current.filter((_, itemIndex) => itemIndex !== index))} className="absolute right-1 top-1 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white" aria-label="Hapus pilihan foto">×</button></div>)}</div>}
              <span className="text-xs text-gray-500">Foto diunggah berurutan setelah profil berhasil disimpan. Maksimal 4 foto total per talent.</span>
            </label>
            {form.id && (() => {
              const editingTalent = adminTalents.find((item) => item.id === form.id);
              if (!editingTalent) return null;
              return (
                <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700 md:col-span-2">
                  <div className="mb-3">
                    <p className="text-sm font-black">Kelola foto talent</p>
                    <p className="text-xs text-gray-500">Ganti atau hapus foto yang sudah tersimpan di sini. Maksimal 4 foto per talent.</p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {(editingTalent.photos || []).map((photo) => (
                      <div key={photo.id} className="relative h-24 w-24 overflow-hidden rounded-lg bg-gray-100 dark:bg-gray-800">
                        {photo.preview_url && <img src={photo.preview_url} alt={`Foto ${photo.sort_order} ${editingTalent.name}`} className="h-full w-full object-cover" />}
                        <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] text-white">#{photo.sort_order}</span>
                        <label className="absolute left-1 top-1 cursor-pointer rounded bg-white/95 px-1.5 py-1 text-[9px] font-bold text-gray-900 shadow">
                          Ganti
                          <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={uploading} onChange={(e) => { const file = e.currentTarget.files?.[0]; void replacePhoto(editingTalent.id, photo.id, file); e.currentTarget.value = ""; }} />
                        </label>
                        <button type="button" onClick={() => void deletePhoto(photo.id)} className="absolute right-1 top-1 rounded-full bg-red-600 px-2 py-1 text-[10px] font-bold text-white">×</button>
                      </div>
                    ))}
                    {(editingTalent.photos?.length || 0) < 4 && (
                      <label className="flex h-24 w-24 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-gray-300 text-xs font-bold text-gray-500 hover:border-red-500">
                        <span className="text-2xl">+</span>Tambah foto
                        <input type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" disabled={uploading} onChange={(e) => {
                          const files = Array.from(e.target.files || []);
                          const remaining = 4 - (editingTalent.photos?.length || 0);
                          if (files.length > remaining) setNotice("Maksimal " + remaining + " foto lagi untuk " + editingTalent.name + ".");
                          const valid = files.filter((file) => ["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 8 * 1024 * 1024).slice(0, remaining);
                          if (valid.length !== Math.min(files.length, remaining)) setNotice("Sebagian file tidak valid. Gunakan JPG, PNG, atau WebP maksimal 8 MB per foto.");
                          void uploadPhotos(editingTalent.id, valid);
                          e.currentTarget.value = "";
                        }} />
                      </label>
                    )}
                  </div>
                </div>
              );
            })()}
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Tampilkan di katalog publik</label>
            <div className="flex flex-wrap gap-2 md:col-span-2"><button disabled={saving} className="rounded-xl bg-red-600 px-5 py-3 text-sm font-black text-white disabled:opacity-50">{saving ? "Menyimpan..." : form.id ? "Simpan Perubahan" : "Tambah Talent"}</button>{form.id && <button type="button" onClick={() => { setForm(emptyForm); setSelectedPhotoFiles([]); }} className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-bold dark:border-gray-700">Batal Edit</button>}</div>
          </form>
          <div className="mt-8 space-y-4">
            {adminTalents.map((talent) => <div key={talent.id} className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div><p className="font-black">{talent.name} <span className="text-xs font-normal text-gray-500">· {talent.age} tahun · {talent.region}</span></p><p className="mt-1 text-xs text-red-600">{talent.talent_type} · {talent.role} · {talent.is_active ? "Aktif" : "Disembunyikan"}</p></div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setForm({ id: talent.id, name: talent.name, age: String(talent.age), region: talent.region, talent_type: talent.talent_type, role: talent.role.split(",").map((item) => item.trim()).filter((item) => TALENT_ROLES.includes(item as (typeof TALENT_ROLES)[number])), is_active: talent.is_active })} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold dark:border-gray-700">Edit</button>
                  <button type="button" onClick={() => void toggleTalentActive(talent)} className={`rounded-lg border px-3 py-2 text-xs font-bold ${talent.is_active ? "border-amber-200 text-amber-700" : "border-green-200 text-green-700"}`}>{talent.is_active ? "OFF · Sembunyikan" : "ON · Tampilkan"}</button>
                  <button type="button" onClick={() => void deleteTalent(talent.id)} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600">Hapus</button>
                </div>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto]"><input type="date" min={today} value={bookingDate} onChange={(e) => setBookingDate(e.target.value)} className="rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm dark:border-gray-700" /><button disabled={!bookingDate} onClick={() => void setBooked(talent.id, bookingDate, true)} className="rounded-lg bg-gray-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-40 dark:bg-white dark:text-gray-900">Tandai Booked</button></div>
              <div className="mt-3 flex flex-wrap gap-2">{talent.bookings.map((booking) => <button key={booking.date} onClick={() => void setBooked(talent.id, booking.date, false)} title="Klik untuk mengembalikan tanggal menjadi tersedia" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:bg-red-950/40 dark:text-red-300">{booking.date} · Booked ×</button>)}</div>
            </div>)}
            {!adminTalents.length && <p className="py-8 text-center text-sm text-gray-500">Belum ada data talent.</p>}
          </div>
        </div>
      </section>}

      {selected && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-5" onClick={() => setSelected(null)}>
        <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-3xl bg-white p-5 dark:bg-gray-950 sm:rounded-3xl sm:p-7" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black tracking-[.2em] text-red-600">TALENT PROFILE</p><h2 className="mt-2 text-2xl font-black">{selected.name}</h2><p className="mt-1 text-sm text-gray-500">{selected.role} · {selected.region}</p></div><button onClick={() => setSelected(null)} className="rounded-full border border-gray-200 px-3 py-2 text-sm dark:border-gray-700">✕</button></div>
          <div className="mt-6 grid gap-3 grid-cols-2 sm:grid-cols-4">{selected.photos.map((photo) => <div key={photo.id} onContextMenu={(event) => event.preventDefault()} style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" }} className="aspect-[4/5] overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800 select-none">{photo.preview_url && <img src={photo.preview_url} alt={selected.name} draggable={false} onDragStart={(event) => event.preventDefault()} className="h-full w-full select-none object-cover" />}</div>)}</div>
          <div className="mt-7 rounded-2xl border border-gray-200 p-4 dark:border-gray-800">
            <div className="flex items-center justify-between gap-3"><div><h3 className="font-black">Kalender Ketersediaan</h3><p className="mt-1 text-xs text-gray-500">Tanggal merah menandakan talent sudah booked.</p></div><div className="flex gap-2"><button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="rounded-lg border px-3 py-1 dark:border-gray-700">‹</button><button onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="rounded-lg border px-3 py-1 dark:border-gray-700">›</button></div></div>
            <p className="my-4 text-center font-bold">{month.toLocaleDateString("id-ID", { month: "long", year: "numeric" })}</p>
            <div className="grid grid-cols-7 gap-1 text-center text-xs">{["Sen","Sel","Rab","Kam","Jum","Sab","Min"].map((day) => <span key={day} className="py-2 font-bold text-gray-500">{day}</span>)}{monthDays.map((day, index) => { const date = day ? `${month.getFullYear()}-${String(month.getMonth()+1).padStart(2,"0")}-${String(day).padStart(2,"0")}` : ""; const booked = selectedBookings.some((item) => item.date === date); const past = Boolean(day && date < today); return <span key={index} className={`rounded-lg py-2 font-semibold ${!day ? "" : booked ? "bg-red-600 text-white" : past ? "bg-gray-200 text-gray-500 dark:bg-gray-700 dark:text-gray-400" : "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-300"}`}>{day || ""}</span>; })}</div>
            <div className="mt-4 flex flex-wrap gap-3 text-xs"><span className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-green-500" /> Available</span><span className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-red-600" /> Booked</span><span className="flex items-center gap-2"><i className="h-3 w-3 rounded bg-gray-300 dark:bg-gray-600" /> Terlewat</span></div>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-gray-500">Hubungi MAKICOS untuk informasi dan permintaan booking talent.</p><a href={`https://wa.me/6281381067774?text=${encodeURIComponent(`Halo MAKICOS, saya ingin menanyakan booking talent ${selected.name}.`)}`} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-green-600 px-5 py-3 text-sm font-black text-white">Hubungi untuk Booking ↗</a></div>
        </div>
      </div>}
      <footer className="border-t border-gray-200 bg-white py-7 text-center text-xs text-gray-500 dark:border-gray-800 dark:bg-gray-950">© {new Date().getFullYear()} NGIPEN · MAKICOS</footer>
    </main>
  );
}
