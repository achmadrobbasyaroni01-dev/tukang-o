-- ============================================================================
-- TUKANG O - Sistem Persetujuan Akun TUKANG (FINAL)
-- Idempoten (aman diulang). Tidak ada SQL destruktif.
-- Tidak menghapus tabel, kolom, data, atau akun pengguna.
-- Semua perubahan berlaku di database Supabase setelah dijalankan di SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Fungsi bantu role (case-insensitive)
--    Didefinisikan ulang di sini agar pasti terpasang di database,
--    terlepas dari versi migration inti yang sudah dijalankan sebelumnya.
-- ----------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and lower(role) = 'admin'
  );
$$;

create or replace function public.is_tukang()
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and lower(role) = 'tukang'
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. Kolom approval_status pada public.profiles
--    - NOT NULL DEFAULT 'approved' : baris lama (termasuk TUKANG lama) otomatis 'approved'
--    - CHECK constraint : hanya nilai pending / approved / rejected
--    - Idempoten : ADD COLUMN IF NOT EXISTS, constraint dicek via pg_constraint
-- ----------------------------------------------------------------------------

alter table public.profiles
  add column if not exists approval_status text
  not null default 'approved';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_approval_status_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_approval_status_check
      check (approval_status in ('pending', 'approved', 'rejected'));
  end if;
end
$$;

-- ----------------------------------------------------------------------------
-- 3. Backfill TUKANG lama
--    Kolom baru sudah di-DEFAULT 'approved' saat dibuat, sehingga baris lama
--    sudah terisi 'approved'. Update ini hanya menyentuh baris yang somehow
--    masih NULL (misal dari migrasi parsial), dan TIDAK akan mengubah
--    'rejected' menjadi 'approved' saat dijalankan ulang.
-- ----------------------------------------------------------------------------

update public.profiles
set approval_status = 'approved'
where lower(role) = 'tukang' and approval_status is null;

-- ----------------------------------------------------------------------------
-- 4. Fungsi handle_new_user() (didefinisikan ulang)
--    - Role disimpan lowercase: 'tukang', 'client' (bukan uppercase)
--    - Metadata 'admin' dari registrasi publik dipaksa jadi 'client'
--    - TUKANG baru: approval_status = 'pending'
--    - CLIENT baru: approval_status = 'approved'
--    - SECURITY DEFINER, SET search_path = '', ON CONFLICT DO NOTHING
-- ----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role, approval_status)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    case
      when lower(new.raw_user_meta_data ->> 'role') = 'tukang' then 'tukang'
      when lower(new.raw_user_meta_data ->> 'role') = 'client' then 'client'
      else 'client'
    end,
    case
      when lower(new.raw_user_meta_data ->> 'role') = 'tukang' then 'pending'
      else 'approved'
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. Trigger perlindungan approval_status
--    - Hanya public.is_admin() (melalui JWT user aplikasi) yang boleh mengubah.
--    - service_role (SQL Editor / admin basis data) dilewati untuk administrasi.
--    - Pengguna biasa (termasuk TUKANG sendiri) diblokir dengan exception.
--    - auth.jwt() NULL (tanpa sesi) dilewati di trigger; RLS terpisah akan menangani.
-- ----------------------------------------------------------------------------

create or replace function public.protect_approval_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.approval_status is distinct from old.approval_status then
    if auth.jwt() is not null
       and coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
      if not public.is_admin() then
        raise exception 'Hanya admin yang dapat mengubah status persetujuan';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_approval_status on public.profiles;
create trigger protect_approval_status
  before update on public.profiles
  for each row execute function public.protect_approval_status();

-- ----------------------------------------------------------------------------
-- SELESAI. Verifikasi setelah menjalankan di Supabase SQL Editor:
--   select id, email, full_name, role, approval_status from public.profiles order by role, approval_status;
--   select conname, contype from pg_constraint where conrelid = 'public.profiles'::regclass;
--   select proname from pg_proc where proname in ('is_admin','is_tukang','handle_new_user','protect_approval_status');
-- ============================================================================