"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";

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
  views_count: number;
  likes_count: number;
  created_at?: string;
};
type AdminTalent = Talent & { age: number; is_active: boolean; created_at?: string };
type FormState = {
  id: string;
  name: string;
  age: string;
  region: string;
  talent_type: "COSPLAY" | "EVENT";
  role: string;
  is_active: boolean;
};
const TALENT_ROLES_BY_TYPE = {
  COSPLAY: ["COSPLAYER"],
  EVENT: ["COSPLAY JUDGES", "MC", "PERFORMANCE", "DUBBING JUDGES"],
} as const;
const emptyForm: FormState = {
  id: "", name: "", age: "", region: "", talent_type: "COSPLAY", role: "COSPLAYER", is_active: true,
};


export default function TalentCosplayPage() {
  const [talents, setTalents] = useState<Talent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [regionFilter, setRegionFilter] = useState("ALL");
  const [sortFilter, setSortFilter] = useState("VIEWS");
  const [currentPage, setCurrentPage] = useState(1);
  const TALENTS_PER_PAGE = 8;
  const [selected, setSelected] = useState<Talent | null>(null);
  const [selectedProfileLoading, setSelectedProfileLoading] = useState(false);
  const [selectedLiked, setSelectedLiked] = useState(false);
  const profileRequestId = useRef(0);
  const [canLikeSelected, setCanLikeSelected] = useState(false);
  const [likeSaving, setLikeSaving] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [adminTalents, setAdminTalents] = useState<AdminTalent[]>([]);
  const [adminSearch, setAdminSearch] = useState("");
  const [adminTypeFilter, setAdminTypeFilter] = useState("ALL");
  const [adminStatusFilter, setAdminStatusFilter] = useState("ALL");
  const [adminRegionFilter, setAdminRegionFilter] = useState("ALL");
  const [adminSort, setAdminSort] = useState("NEWEST");
  const [adminPage, setAdminPage] = useState(1);
  const [adminPageSize, setAdminPageSize] = useState(10);
  const [openBookingId, setOpenBookingId] = useState("");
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
  const filtered = useMemo(() => {
    const result = talents.filter((talent) => {
      const matchesSearch = [talent.name, talent.role, talent.region].join(" ").toLowerCase().includes(search.toLowerCase());
      return matchesSearch && (typeFilter === "ALL" || talent.talent_type === typeFilter) &&
        (regionFilter === "ALL" || talent.region === regionFilter);
    });

    const createdAt = (talent: Talent) => talent.created_at ? new Date(talent.created_at).getTime() : 0;
    return result.sort((a, b) => {
      if (sortFilter === "NEWEST") return createdAt(b) - createdAt(a) || a.name.localeCompare(b.name, "id");
      if (sortFilter === "OLDEST") return createdAt(a) - createdAt(b) || a.name.localeCompare(b.name, "id");
      if (sortFilter === "AZ") return a.name.localeCompare(b.name, "id");
      if (sortFilter === "ZA") return b.name.localeCompare(a.name, "id");
      if (sortFilter === "LIKES") {
        return (b.likes_count || 0) - (a.likes_count || 0) ||
          (b.views_count || 0) - (a.views_count || 0) ||
          createdAt(b) - createdAt(a);
      }
      return (b.views_count || 0) - (a.views_count || 0) ||
        (b.likes_count || 0) - (a.likes_count || 0) ||
        createdAt(b) - createdAt(a);
    });
  }, [talents, search, typeFilter, regionFilter, sortFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / TALENTS_PER_PAGE));
  const paginatedTalents = useMemo(
    () => filtered.slice((currentPage - 1) * TALENTS_PER_PAGE, currentPage * TALENTS_PER_PAGE),
    [filtered, currentPage],
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [search, typeFilter, regionFilter, sortFilter]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const openTalentDetail = (talent: Talent) => {
    const requestId = ++profileRequestId.current;
    // Open immediately from catalog data; detail resources hydrate afterward.
    setSelected({
      ...talent,
      photos: [],
      bookings: [],
    });
    setSelectedLiked(false);
    setCanLikeSelected(false);
    setSelectedProfileLoading(true);
    setMonth(new Date());

    const loadDetails = async () => {
      try {
        const [detailResponse, engagementResponse] = await Promise.all([
          fetch("/api/talents?detail=" + encodeURIComponent(talent.id), {
            cache: "no-store",
            credentials: "same-origin",
          }),
          fetch("/api/talents/engagement", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "view", talent_id: talent.id }),
          }),
        ]);

        const [detail, engagement] = await Promise.all([
          detailResponse.json(),
          engagementResponse.json(),
        ]);
        if (requestId !== profileRequestId.current) return;
        if (!detailResponse.ok || !Array.isArray(detail.talents) || !detail.talents[0]) {
          throw new Error(detail.error || "Gagal memuat foto talent.");
        }

        const detailTalent = detail.talents[0] as Talent;
        if (engagementResponse.ok) {
          setSelectedLiked(engagement.liked === true);
          setCanLikeSelected(engagement.canLike === true);
          if (typeof engagement.views_count === "number") detailTalent.views_count = engagement.views_count;
          if (typeof engagement.likes_count === "number") detailTalent.likes_count = engagement.likes_count;
          if (engagement.recorded === true && typeof engagement.views_count === "number") {
            setTalents((current) => current.map((item) => item.id === talent.id
              ? { ...item, views_count: engagement.views_count }
              : item));
          }
        }
        setSelected(detailTalent);
      } catch (error) {
        if (requestId === profileRequestId.current) {
          setNotice(error instanceof Error ? error.message : "Gagal memuat detail talent.");
        }
      } finally {
        if (requestId === profileRequestId.current) setSelectedProfileLoading(false);
      }
    };

    void loadDetails();
  };

  const toggleSelectedLike = async () => {
    if (!selected || !canLikeSelected || likeSaving) return;
    const nextLiked = !selectedLiked;
    setLikeSaving(true);
    try {
      const response = await fetch("/api/talents/engagement", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "like", talent_id: selected.id, liked: nextLiked }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gagal memperbarui like.");
      setSelectedLiked(result.liked === true);
      if (typeof result.likes_count === "number") {
        setSelected((current) => current ? { ...current, likes_count: result.likes_count } : current);
        setTalents((current) => current.map((item) => item.id === selected.id
          ? { ...item, likes_count: result.likes_count }
          : item));
        setAdminTalents((current) => current.map((item) => item.id === selected.id
          ? { ...item, likes_count: result.likes_count }
          : item));
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Gagal memperbarui like.");
    } finally {
      setLikeSaving(false);
    }
  };

  useEffect(() => {
    if (!selected?.id) return;
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) return;

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const channel = supabase.channel("talent-likes:" + selected.id, {
      config: { broadcast: { self: false } },
    });
    channel.on("broadcast", { event: "likes_count_updated" }, (message) => {
      const payload = message.payload as { talent_id?: string; likes_count?: number };
      if (payload.talent_id !== selected.id || typeof payload.likes_count !== "number") return;
      setSelected((current) => current?.id === selected.id
        ? { ...current, likes_count: payload.likes_count as number }
        : current);
      setTalents((current) => current.map((item) => item.id === selected.id
        ? { ...item, likes_count: payload.likes_count as number }
        : item));
      setAdminTalents((current) => current.map((item) => item.id === selected.id
        ? { ...item, likes_count: payload.likes_count as number }
        : item));
    }).subscribe();

    return () => { void supabase.removeChannel(channel); };
  }, [selected?.id]);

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
        role: form.role,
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

  const adminRegions = useMemo(
    () => Array.from(new Set(adminTalents.map((talent) => talent.region.trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, "id")),
    [adminTalents],
  );
  const adminFilteredTalents = useMemo(() => {
    const keyword = adminSearch.trim().toLocaleLowerCase("id");
    const result = adminTalents.filter((talent) => {
      const matchesSearch = !keyword ||
        [talent.name, talent.role, talent.region].some((value) => value.toLocaleLowerCase("id").includes(keyword));
      const matchesType = adminTypeFilter === "ALL" || talent.talent_type === adminTypeFilter;
      const matchesStatus = adminStatusFilter === "ALL" ||
        (adminStatusFilter === "ACTIVE" ? talent.is_active : !talent.is_active);
      const matchesRegion = adminRegionFilter === "ALL" || talent.region === adminRegionFilter;
      return matchesSearch && matchesType && matchesStatus && matchesRegion;
    });
    return result.sort((a, b) => {
      if (adminSort === "OLDEST") return (a.created_at || "").localeCompare(b.created_at || "");
      if (adminSort === "AZ") return a.name.localeCompare(b.name, "id");
      if (adminSort === "ZA") return b.name.localeCompare(a.name, "id");
      return (b.created_at || "").localeCompare(a.created_at || "");
    });
  }, [adminTalents, adminSearch, adminTypeFilter, adminStatusFilter, adminRegionFilter, adminSort]);
  const adminTotalPages = Math.max(1, Math.ceil(adminFilteredTalents.length / adminPageSize));
  const adminPaginatedTalents = useMemo(
    () => adminFilteredTalents.slice((adminPage - 1) * adminPageSize, adminPage * adminPageSize),
    [adminFilteredTalents, adminPage, adminPageSize],
  );
  const adminStats = useMemo(() => ({
    totalViews: adminTalents.reduce((sum, talent) => sum + (talent.views_count || 0), 0),
    totalLikes: adminTalents.reduce((sum, talent) => sum + (talent.likes_count || 0), 0),
    total: adminTalents.length,
    active: adminTalents.filter((talent) => talent.is_active).length,
    hidden: adminTalents.filter((talent) => !talent.is_active).length,
    cosplay: adminTalents.filter((talent) => talent.talent_type === "COSPLAY").length,
    event: adminTalents.filter((talent) => talent.talent_type === "EVENT").length,
  }), [adminTalents]);

  useEffect(() => {
    setAdminPage(1);
  }, [adminSearch, adminTypeFilter, adminStatusFilter, adminRegionFilter, adminSort, adminPageSize]);

  useEffect(() => {
    if (adminPage > adminTotalPages) setAdminPage(adminTotalPages);
  }, [adminPage, adminTotalPages]);

  const selectedBookings = selected?.bookings || [];
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1);
  const firstWeekday = (monthStart.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const monthDays = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, index) => index + 1)];
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(new Date());

  const renderTalentForm = () => (
    <form onSubmit={saveTalent} className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
    <input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nama talent" className="h-12 w-full min-w-0 self-start rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm dark:border-gray-700" />
    <input required type="number" min="1" max="120" value={form.age} onChange={(e) => setForm({ ...form, age: e.target.value })} placeholder="Usia" className="h-12 w-full min-w-0 self-start rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm dark:border-gray-700" />
    <input required maxLength={150} value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} placeholder="Wilayah / kota" className="h-12 w-full min-w-0 self-start rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm dark:border-gray-700" />
    <label className="flex min-w-0 flex-col gap-2 text-sm font-semibold">
    Role / spesialisasi
    <select
    required
    value={form.role}
    onChange={(e) => setForm({ ...form, role: e.target.value })}
    className="h-12 w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-normal dark:border-gray-700 dark:bg-gray-900"
    >
    {TALENT_ROLES_BY_TYPE[form.talent_type].map((role) => (
    <option key={role} value={role}>{role}</option>
    ))}
    </select>
    </label>
    <select value={form.talent_type} onChange={(e) => { const nextType = e.target.value as "COSPLAY" | "EVENT"; setForm({ ...form, talent_type: nextType, role: TALENT_ROLES_BY_TYPE[nextType][0] }); }} className="h-12 w-full min-w-0 self-start rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-700 dark:bg-gray-900"><option value="COSPLAY">Cosplay</option><option value="EVENT">Event</option></select>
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
  );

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
          <p className="mt-5 max-w-2xl text-sm leading-7 text-gray-300 sm:text-base">Punya event seru atau campaign menarik? Kami punya talent yang siap ikut meramaikan dan jadi bagian dari keseruanmu!</p>
          <div className="mt-8 flex flex-wrap gap-3 text-xs font-bold">
            <span className="rounded-full border border-white/15 bg-white/5 px-4 py-2">✦ COSPLAY TALENT</span>
            <span className="rounded-full border border-white/15 bg-white/5 px-4 py-2">✦ EVENT TALENT</span>
          </div>
        </div>
      </section>

      <section id="talent-catalog" className="mx-auto max-w-7xl scroll-mt-6 px-4 py-8 sm:py-10">
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div><p className="text-xs font-black tracking-[.2em] text-red-600">DISCOVER OUR TALENTS</p><h2 className="mt-2 text-2xl font-black sm:text-3xl">Jelajahi Talent</h2><p className="mt-1 text-sm text-gray-500">Yuk, kenali talent kami dan temukan yang paling cocok buat event atau campaign kamu!</p></div>
          {isAdmin && <button onClick={() => setAdminOpen((open) => !open)} className="rounded-xl bg-gray-900 px-4 py-3 text-xs font-black text-white dark:bg-white dark:text-gray-900">{adminOpen ? "Tutup Panel Admin" : "Kelola Talent ↗"}</button>}
        </div>

        <div className="mb-6 grid gap-3 rounded-2xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900 md:grid-cols-[1fr_170px_190px_210px]">
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama, role, atau wilayah..." className="min-w-0 rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm outline-none focus:border-red-500 dark:border-gray-700" />
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="rounded-xl border border-gray-200 bg-transparent px-4 py-3 text-sm dark:border-gray-700"><option value="ALL">Semua kategori</option><option value="COSPLAY">Cosplay</option><option value="EVENT">Event</option></select>
          <select value={regionFilter} onChange={(event) => setRegionFilter(event.target.value)} className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm dark:border-gray-700 dark:bg-gray-900"><option value="ALL">Semua wilayah</option>{regions.map((region) => <option key={region} value={region}>{region}</option>)}</select>
          <select aria-label="Urutkan katalog talent" value={sortFilter} onChange={(event) => setSortFilter(event.target.value)} className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-semibold dark:border-gray-700 dark:bg-gray-900">
            <option value="VIEWS">Views Terbanyak</option>
            <option value="NEWEST">Terbaru</option>
            <option value="OLDEST">Terlama</option>
            <option value="AZ">Nama A–Z</option>
            <option value="ZA">Nama Z–A</option>
            <option value="LIKES">Likes Terbanyak</option>
          </select>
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
                      {(cover?.thumbnail_url || cover?.preview_url) ? <img src={(cover.thumbnail_url || cover.preview_url)!} alt={talent.name} loading="lazy" decoding="async" draggable={false} onDragStart={(event) => event.preventDefault()} className="h-full w-full select-none object-cover transition duration-300 group-hover:scale-105" /> : <div className="flex h-full items-center justify-center text-5xl text-gray-300">✦</div>}
                      <span className="absolute left-2 top-2 rounded-full bg-red-600 px-2 py-1 text-[9px] font-black tracking-wider text-white md:left-3 md:top-3 md:px-3 md:text-[10px]">{talent.talent_type}</span>
                      <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-2 py-1 text-[9px] font-bold text-white md:bottom-3 md:right-3 md:px-3 md:text-[10px]">{talent.photos.length} FOTO</span>
                    </div>
                    <div className="relative min-h-[142px] p-3 pb-12 md:min-h-[174px] md:p-3 lg:min-h-[190px]">
                      <h3 className="line-clamp-2 min-h-10 pr-1 text-sm font-bold md:text-base">{talent.name}</h3>
                      <p className="mt-1 line-clamp-2 text-xs font-semibold text-red-600">{talent.role}</p>
                      <p className="mt-2 truncate text-xs text-gray-500 dark:text-gray-400">⌖ {talent.region}</p>
                      <div className="mt-3 flex items-center gap-3 text-[10px] font-semibold text-gray-500">
                        <span aria-label={Number(talent.views_count || 0).toLocaleString("id-ID") + " views"} className="inline-flex items-center gap-1">
                          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-3.5 w-3.5"><path strokeLinecap="round" strokeLinejoin="round" d="M2.5 12s3.4-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.4 6.5-9.5 6.5S2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.7" /></svg>
                          {Number(talent.views_count || 0).toLocaleString("id-ID")}
                        </span>
                        <span aria-label={Number(talent.likes_count || 0).toLocaleString("id-ID") + " likes"} className="inline-flex items-center gap-1"><span aria-hidden="true">♥</span>{Number(talent.likes_count || 0).toLocaleString("id-ID")}</span>
                      </div><img src="/mascots/kitsune-chan-head.png" alt="" aria-hidden="true" className="ngipen-fox-sticker pointer-events-none absolute bottom-1 right-2 h-10 w-10 object-contain drop-shadow-sm md:h-12 md:w-12" />
                    </div>
                  </button>
                  <div className="flex items-center justify-between border-t border-red-100 bg-gradient-to-r from-white via-red-50/40 to-white px-3 py-2 dark:border-red-950 dark:from-gray-900 dark:via-red-950/20 dark:to-gray-900">
                    <span className="text-[10px] font-semibold text-gray-500 md:text-xs">{talent.talent_type === "COSPLAY" ? "COSPLAY TALENT" : "EVENT TALENT"}</span>
                    <button type="button" onClick={() => { void openTalentDetail(talent); }} className="text-xs font-bold text-red-600">Detail ↗</button>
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
          {!form.id && renderTalentForm()}
          <div className="mt-7 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-7">
            {[
              { label: "Total Talent", value: adminStats.total, detail: "Semua profil" },
              { label: "Aktif", value: adminStats.active, detail: "Tampil di katalog" },
              { label: "Disembunyikan", value: adminStats.hidden, detail: "Tidak tampil publik" },
              { label: "Cosplay", value: adminStats.cosplay, detail: "Kategori talent" },
              { label: "Event", value: adminStats.event, detail: "Kategori talent" },
              { label: "Total Views", value: adminStats.totalViews.toLocaleString("id-ID"), detail: "Kunjungan profil" },
              { label: "Total Likes", value: adminStats.totalLikes.toLocaleString("id-ID"), detail: "Like dari user" },
            ].map((stat) => (
              <div key={stat.label} className="rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-800 dark:bg-gray-950">
                <p className="text-xs font-semibold text-gray-500">{stat.label}</p>
                <p className="mt-2 text-2xl font-black tabular-nums">{stat.value}</p>
                <p className="mt-1 text-[10px] text-gray-500">{stat.detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-7 rounded-2xl border border-gray-200 bg-gray-50/70 p-3 dark:border-gray-800 dark:bg-gray-950/50 sm:p-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.5fr)_repeat(4,minmax(130px,1fr))_auto]">
              <input
                value={adminSearch}
                onChange={(event) => setAdminSearch(event.target.value)}
                placeholder="Cari nama, role, atau wilayah..."
                aria-label="Cari talent admin"
                className="min-w-0 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm outline-none focus:border-red-500 dark:border-gray-700 dark:bg-gray-900"
              />
              <select value={adminTypeFilter} onChange={(event) => setAdminTypeFilter(event.target.value)} aria-label="Filter kategori" className="rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm dark:border-gray-700 dark:bg-gray-900">
                <option value="ALL">Semua kategori</option><option value="COSPLAY">Cosplay</option><option value="EVENT">Event</option>
              </select>
              <select value={adminStatusFilter} onChange={(event) => setAdminStatusFilter(event.target.value)} aria-label="Filter status" className="rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm dark:border-gray-700 dark:bg-gray-900">
                <option value="ALL">Semua status</option><option value="ACTIVE">Aktif</option><option value="HIDDEN">Disembunyikan</option>
              </select>
              <select value={adminRegionFilter} onChange={(event) => setAdminRegionFilter(event.target.value)} aria-label="Filter wilayah" className="rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm dark:border-gray-700 dark:bg-gray-900">
                <option value="ALL">Semua wilayah</option>{adminRegions.map((region) => <option key={region} value={region}>{region}</option>)}
              </select>
              <select value={adminSort} onChange={(event) => setAdminSort(event.target.value)} aria-label="Urutkan talent" className="rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm dark:border-gray-700 dark:bg-gray-900">
                <option value="NEWEST">Terbaru</option><option value="OLDEST">Terlama</option><option value="AZ">Nama A–Z</option><option value="ZA">Nama Z–A</option>
              </select>
              <button type="button" onClick={() => { setAdminSearch(""); setAdminTypeFilter("ALL"); setAdminStatusFilter("ALL"); setAdminRegionFilter("ALL"); setAdminSort("NEWEST"); setAdminPage(1); }} className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs font-bold text-gray-600 hover:border-red-300 hover:text-red-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300">
                Reset Filter
              </button>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-gray-500">
              Menampilkan {adminFilteredTalents.length ? (adminPage - 1) * adminPageSize + 1 : 0}–{Math.min(adminPage * adminPageSize, adminFilteredTalents.length)} dari {adminFilteredTalents.length} talent
              {adminFilteredTalents.length !== adminTalents.length ? ` (dari total ${adminTalents.length})` : ""}
            </p>
            <label className="flex items-center gap-2 text-xs font-semibold text-gray-500">
              Per halaman
              <select value={adminPageSize} onChange={(event) => setAdminPageSize(Number(event.target.value))} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-900 dark:text-white">
                <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
              </select>
            </label>
          </div>

          {adminTalents.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-dashed border-gray-300 px-5 py-12 text-center dark:border-gray-700">
              <p className="font-bold">Belum ada data talent.</p><p className="mt-1 text-sm text-gray-500">Tambahkan talent melalui formulir di atas.</p>
            </div>
          ) : adminFilteredTalents.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-dashed border-gray-300 px-5 py-12 text-center dark:border-gray-700">
              <p className="font-bold">Talent tidak ditemukan.</p><p className="mt-1 text-sm text-gray-500">Coba ubah kata kunci atau filter yang digunakan.</p>
              <button type="button" onClick={() => { setAdminSearch(""); setAdminTypeFilter("ALL"); setAdminStatusFilter("ALL"); setAdminRegionFilter("ALL"); setAdminSort("NEWEST"); }} className="mt-3 text-xs font-bold text-red-600">Reset pencarian</button>
            </div>
          ) : (
            <>
              <div className="mt-4 hidden overflow-visible rounded-2xl border border-gray-200 dark:border-gray-800 md:block">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 dark:bg-gray-950">
                      <tr><th className="px-4 py-3">Talent</th><th className="px-4 py-3">Kategori / Role</th><th className="px-4 py-3">Foto</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Aksi</th></tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {adminPaginatedTalents.map((talent) => (
                        <Fragment key={talent.id}>
                          <tr key={talent.id} className="bg-white dark:bg-gray-900">
                            <td className="px-4 py-4"><p className="font-bold">{talent.name}</p><p className="mt-1 text-xs text-gray-500">{talent.age} tahun · {talent.region}</p></td>
                            <td className="px-4 py-4"><p className="text-xs font-bold">{talent.talent_type}</p><p className="mt-1 text-xs text-gray-500">{talent.role}</p></td>
                            <td className="px-4 py-4 text-xs text-gray-500"><p>{talent.photos.length} / 4 foto</p><p className="mt-1">◉ {Number(talent.views_count || 0).toLocaleString("id-ID")} · ♥ {Number(talent.likes_count || 0).toLocaleString("id-ID")}</p></td>
                            <td className="px-4 py-4"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${talent.is_active ? "bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300" : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"}`}>{talent.is_active ? "Aktif" : "Disembunyikan"}</span></td>
                            <td className="px-4 py-4 text-right">
                              <details className="relative inline-block text-left">
                                <summary className="cursor-pointer list-none rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold hover:border-red-300 dark:border-gray-700">⋯ Aksi</summary>
                                <div className="absolute right-0 z-20 mt-2 w-48 rounded-xl border border-gray-200 bg-white p-1 shadow-xl dark:border-gray-700 dark:bg-gray-900">
                                  <button type="button" onClick={() => { setForm({ id: talent.id, name: talent.name, age: String(talent.age), region: talent.region, talent_type: talent.talent_type, role: talent.role, is_active: talent.is_active }); setSelectedPhotoFiles([]); setNotice(""); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-gray-50 dark:hover:bg-gray-800">Edit Data & Foto</button>
                                  <button type="button" onClick={() => setOpenBookingId((current) => current === talent.id ? "" : talent.id)} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-gray-50 dark:hover:bg-gray-800">Kelola Booking</button>
                                  <button type="button" onClick={() => void toggleTalentActive(talent)} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-gray-50 dark:hover:bg-gray-800">{talent.is_active ? "Sembunyikan Talent" : "Aktifkan Talent"}</button>
                                  <button type="button" onClick={() => void deleteTalent(talent.id)} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30">Hapus Talent</button>
                                </div>
                              </details>
                            </td>
                          </tr>
                          {form.id === talent.id && <tr key={talent.id + "-edit"}><td colSpan={5} className="bg-red-50/40 px-4 py-5 dark:bg-red-950/10"><div className="mb-3 flex items-center justify-between"><p className="text-sm font-black">Edit Talent · {talent.name}</p><button type="button" onClick={() => { setForm(emptyForm); setSelectedPhotoFiles([]); }} className="text-xs font-bold text-gray-500">Tutup ×</button></div>{renderTalentForm()}</td></tr>}
                          {openBookingId === talent.id && <tr key={talent.id + "-booking"}><td colSpan={5} className="bg-gray-50 px-4 py-4 dark:bg-gray-950"><div className="grid gap-3 sm:grid-cols-[1fr_auto]"><div><p className="text-xs font-black">Kalender Booking · {talent.name}</p><p className="mt-1 text-xs text-gray-500">Tanggal merah adalah tanggal yang sudah dipesan.</p></div><div className="flex gap-2"><input type="date" min={today} value={bookingDate} onChange={(event) => setBookingDate(event.target.value)} className="min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm dark:border-gray-700 dark:bg-gray-900"/><button type="button" disabled={!bookingDate} onClick={() => void setBooked(talent.id, bookingDate, true)} className="rounded-lg bg-gray-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-40 dark:bg-white dark:text-gray-900">Tandai Booked</button></div></div><div className="mt-3 flex flex-wrap gap-2">{talent.bookings.map((booking) => <button key={booking.date} type="button" onClick={() => void setBooked(talent.id, booking.date, false)} title="Klik untuk mengembalikan tanggal menjadi tersedia" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:bg-red-950/40 dark:text-red-300">{booking.date} · Booked ×</button>)}</div></td></tr>}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="mt-4 space-y-3 md:hidden">
                {adminPaginatedTalents.map((talent) => (
                  <article key={talent.id} className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
                    <div className="flex items-start gap-3">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gray-100 text-lg font-black text-red-600 dark:bg-gray-800">{talent.photos[0]?.thumbnail_url ? <img src={talent.photos[0].thumbnail_url} alt="" className="h-full w-full object-cover"/> : talent.name.slice(0,1).toUpperCase()}</div>
                      <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="truncate text-sm font-black">{talent.name}</h3><span className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${talent.is_active ? "bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300" : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300"}`}>{talent.is_active ? "Aktif" : "Hidden"}</span></div><p className="mt-1 truncate text-xs text-gray-500">{talent.role} · {talent.region}</p><p className="mt-1 text-[10px] text-gray-400">{talent.talent_type} · {talent.age} tahun · {talent.photos.length}/4 foto</p><p className="mt-1 text-[10px] font-semibold text-gray-500">◉ {Number(talent.views_count || 0).toLocaleString("id-ID")} · ♥ {Number(talent.likes_count || 0).toLocaleString("id-ID")}</p></div>
                      <details className="relative shrink-0">
                        <summary aria-label={`Aksi untuk ${talent.name}`} className="cursor-pointer list-none rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-700">⋯</summary>
                        <div className="absolute right-0 z-20 mt-2 w-48 rounded-xl border border-gray-200 bg-white p-1 shadow-xl dark:border-gray-700 dark:bg-gray-900">
                          <button type="button" onClick={() => { setForm({ id: talent.id, name: talent.name, age: String(talent.age), region: talent.region, talent_type: talent.talent_type, role: talent.role, is_active: talent.is_active }); setSelectedPhotoFiles([]); setNotice(""); }} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-gray-50 dark:hover:bg-gray-800">Edit Data & Foto</button>
                          <button type="button" onClick={() => setOpenBookingId((current) => current === talent.id ? "" : talent.id)} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-gray-50 dark:hover:bg-gray-800">Kelola Booking</button>
                          <button type="button" onClick={() => void toggleTalentActive(talent)} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-semibold hover:bg-gray-50 dark:hover:bg-gray-800">{talent.is_active ? "Sembunyikan" : "Aktifkan"}</button>
                          <button type="button" onClick={() => void deleteTalent(talent.id)} className="block w-full rounded-lg px-3 py-2 text-left text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30">Hapus Talent</button>
                        </div>
                      </details>
                    </div>
                    {form.id === talent.id && <div className="mt-4 border-t border-gray-100 pt-4 dark:border-gray-800"><div className="mb-3 flex items-center justify-between"><p className="text-sm font-black">Edit Data & Foto</p><button type="button" onClick={() => { setForm(emptyForm); setSelectedPhotoFiles([]); }} className="text-xs font-bold text-gray-500">Tutup ×</button></div>{renderTalentForm()}</div>}
                    {openBookingId === talent.id && <div className="mt-4 border-t border-gray-100 pt-4 dark:border-gray-800"><p className="mb-3 text-xs font-black">Kelola Booking</p><div className="grid gap-2 sm:grid-cols-[1fr_auto]"><input type="date" min={today} value={bookingDate} onChange={(event) => setBookingDate(event.target.value)} className="min-w-0 rounded-lg border border-gray-200 bg-transparent px-3 py-2 text-sm dark:border-gray-700"/><button type="button" disabled={!bookingDate} onClick={() => void setBooked(talent.id, bookingDate, true)} className="rounded-lg bg-gray-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-40 dark:bg-white dark:text-gray-900">Tandai Booked</button></div><div className="mt-3 flex flex-wrap gap-2">{talent.bookings.map((booking) => <button key={booking.date} type="button" onClick={() => void setBooked(talent.id, booking.date, false)} title="Klik untuk mengembalikan tanggal menjadi tersedia" className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-700 dark:bg-red-950/40 dark:text-red-300">{booking.date} · Booked ×</button>)}</div></div>}
                  </article>
                ))}
              </div>

              <div className="mt-6 flex flex-col items-center justify-between gap-3 border-t border-gray-100 pt-5 dark:border-gray-800 sm:flex-row">
                <p className="text-xs text-gray-500">Halaman {adminPage} dari {adminTotalPages}</p>
                <nav aria-label="Navigasi halaman manajemen talent" className="flex flex-wrap items-center justify-center gap-1.5">
                  <button type="button" disabled={adminPage === 1} onClick={() => setAdminPage((page) => Math.max(1, page - 1))} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold disabled:opacity-40 dark:border-gray-700">‹ Sebelumnya</button>
                  {Array.from({ length: adminTotalPages }, (_, index) => index + 1).map((page) => <button key={page} type="button" aria-current={adminPage === page ? "page" : undefined} onClick={() => setAdminPage(page)} className={`min-w-9 rounded-lg px-3 py-2 text-xs font-black ${adminPage === page ? "bg-red-600 text-white" : "border border-gray-200 text-gray-600 dark:border-gray-700 dark:text-gray-300"}`}>{page}</button>)}
                  <button type="button" disabled={adminPage === adminTotalPages} onClick={() => setAdminPage((page) => Math.min(adminTotalPages, page + 1))} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-bold disabled:opacity-40 dark:border-gray-700">Berikutnya ›</button>
                </nav>
              </div>
            </>
          )}
        </div>
      </section>}

      {selected && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-5" onClick={() => { profileRequestId.current += 1; setSelected(null); setSelectedProfileLoading(false); }}>
        <div className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-t-3xl bg-white p-5 dark:bg-gray-950 sm:rounded-3xl sm:p-7" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black tracking-[.2em] text-red-600">TALENT PROFILE</p><h2 className="mt-2 text-2xl font-black">{selected.name}</h2><p className="mt-1 text-sm text-gray-500">{selected.role} · {selected.region}</p></div><button onClick={() => { profileRequestId.current += 1; setSelected(null); setSelectedProfileLoading(false); }} className="rounded-full border border-gray-200 px-3 py-2 text-sm dark:border-gray-700">✕</button></div>
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl bg-gray-50 px-4 py-3 text-sm dark:bg-gray-900"><span>◉ <strong>{Number(selected.views_count || 0).toLocaleString("id-ID")}</strong> views</span><span>♥ <strong>{Number(selected.likes_count || 0).toLocaleString("id-ID")}</strong> likes</span><button type="button" disabled={!canLikeSelected || likeSaving} onClick={() => void toggleSelectedLike()} className={`ml-auto rounded-full px-4 py-2 text-xs font-black ${selectedLiked ? "bg-red-600 text-white" : "border border-red-200 text-red-600 dark:border-red-900"} disabled:cursor-not-allowed disabled:opacity-50`}>{likeSaving ? "Memproses..." : selectedLiked ? "♥ Disukai" : "♡ Like"}</button>{!canLikeSelected && <span className="w-full text-[11px] text-gray-500">Login sebagai User untuk memberi like. Admin tidak dihitung.</span>}</div>
          <div className="mt-6 grid gap-3 grid-cols-2 sm:grid-cols-4">
            {selectedProfileLoading && selected.photos.length === 0
              ? [0, 1, 2, 3].map((item) => <div key={item} className="aspect-[4/5] animate-pulse rounded-xl bg-gray-200 dark:bg-gray-800" />)
              : selected.photos.map((photo) => <div key={photo.id} onContextMenu={(event) => event.preventDefault()} style={{ WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" }} className="aspect-[4/5] overflow-hidden rounded-xl bg-gray-100 dark:bg-gray-800 select-none">{photo.preview_url && <img src={photo.preview_url} alt={selected.name} loading="lazy" draggable={false} onDragStart={(event) => event.preventDefault()} className="h-full w-full select-none object-cover" />}</div>)}
          </div>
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
