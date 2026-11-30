-- NGIPEN Popup Announcement
-- Jalankan sekali di Supabase SQL Editor.

create table if not exists public.ngipen_announcement_settings (
  id smallint primary key default 1 check (id = 1),
  is_enabled boolean not null default true,
  title text not null,
  message text not null,
  button_text text not null,
  button_url text not null,
  updated_at timestamptz not null default now(),
  constraint ngipen_announcement_button_url_https
    check (button_url ~* '^https://')
);

alter table public.ngipen_announcement_settings enable row level security;

-- Seluruh akses aplikasi melewati API server yang memverifikasi sesi Admin.
-- Browser anon/authenticated tidak memperoleh akses langsung ke tabel.
revoke all on table public.ngipen_announcement_settings from anon, authenticated;
grant select, insert, update, delete on table public.ngipen_announcement_settings to service_role;

insert into public.ngipen_announcement_settings (
  id,
  is_enabled,
  title,
  message,
  button_text,
  button_url
)
values (
  1,
  true,
  'Bantu NGIPEN Terus Berkembang!',
  'NGIPEN hadir untuk membantu kamu menemukan informasi dan jadwal event jejepangan dari berbagai daerah di Indonesia. Dukunganmu melalui MAKICOS ID membantu kami menjaga website ini tetap berjalan, mengembangkan fitur, dan memperluas informasi event agar semakin banyak komunitas dapat terhubung.

Jika NGIPEN bermanfaat untukmu, yuk ikut mendukung perjalanannya!',
  'SUPPORT US',
  'https://trakteer.id/makicos.id/tip'
)
on conflict (id) do nothing;
