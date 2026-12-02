begin;

-- 1. Tabel data utama
create table if not exists public.santri (
  id uuid primary key default gen_random_uuid(),
  nis text not null unique,
  nama text not null,
  gender text not null,
  kamar text not null,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.pengurus (
  id uuid primary key default gen_random_uuid(),
  kode text not null unique,
  nama text not null,
  jabatan text not null,
  bidang text not null,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.kamar (
  id uuid primary key default gen_random_uuid(),
  kode text not null unique,
  nama text not null,
  kapasitas text not null,
  pengasuh text not null,
  penghuni text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.alquran (
  id uuid primary key default gen_random_uuid(),
  nama text not null,
  program text not null,
  capaian text not null,
  pembimbing text not null,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.formal (
  id uuid primary key default gen_random_uuid(),
  nis text not null unique,
  nama text not null,
  kelas text not null,
  wali text not null,
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.diniyah (
  id uuid primary key default gen_random_uuid(),
  nis text not null unique,
  nama text not null,
  kelas text not null,
  tingkat text not null,
  status text not null,
  created_at timestamptz not null default now()
);

-- 2. Tabel user manual (tanpa email)
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password text not null,
  nama text not null,
  role text not null default 'admin',
  created_at timestamptz not null default now()
);

-- Masukkan akun testing arfat / 131415
insert into public.users (username, password, nama, role)
values ('arfat', '131415', 'Arfat Admin', 'admin')
on conflict (username) do nothing;

-- 3. Berikan akses penuh ke anon key agar bisa langsung dipakai tanpa Auth
grant usage on schema public to anon, authenticated;
grant all privileges on all tables in schema public to anon, authenticated;
grant all privileges on all sequences in schema public to anon, authenticated;

alter table public.santri disable row level security;
alter table public.pengurus disable row level security;
alter table public.kamar disable row level security;
alter table public.alquran disable row level security;
alter table public.formal disable row level security;
alter table public.diniyah disable row level security;
alter table public.users disable row level security;

commit;
