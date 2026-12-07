-- ============================================================================
-- TUKANG O - Migrasi Integrasi Supabase Auth + Data
-- Jalankan SATU KALI di Supabase SQL Editor. Idempoten (aman diulang).
-- Tabel yang sudah ada TIDAK dihapus. Tidak ada SQL destruktif.
-- FINAL RLS AUDIT: mengganti policy lama yang terbukti ada/konflik.
-- ============================================================================

-- ============================================================================
-- 1. NORMALISASI ROLE (standar tunggal: CLIENT, TUKANG, ADMIN)
-- ============================================================================
update public.profiles
set role = 'CLIENT'
where role = 'PELANGGAN';

-- ============================================================================
-- 2. KOLOM TAMBAHAN PADA orders (costBreakdown, checklist, notas, handover, dll)
-- ============================================================================
alter table public.orders add column if not exists category_label text;
alter table public.orders add column if not exists customer_name text;
alter table public.orders add column if not exists tukang_name text;
alter table public.orders add column if not exists cost_breakdown jsonb not null default '[]'::jsonb;
alter table public.orders add column if not exists checklist jsonb;
alter table public.orders add column if not exists notas jsonb;
alter table public.orders add column if not exists handover jsonb;
alter table public.orders add column if not exists idempotency_key text;

create unique index if not exists orders_idempotency_key_idx
  on public.orders (idempotency_key)
  where idempotency_key is not null;

-- Isi kolom yang masih kosong dari data yang sudah ada (hanya UPDATE NULL)
update public.orders o
set customer_name = p.full_name
from public.profiles p
where o.customer_id = p.id
  and (o.customer_name is null or o.customer_name = '');

update public.orders o
set tukang_name = p.full_name
from public.profiles p
where o.tukang_id = p.id
  and (o.tukang_name is null or o.tukang_name = '');

update public.orders
set category_label = category
where category_label is null or category_label = '';

-- ============================================================================
-- 3. TABEL withdrawals (dompet/penarikan) - hanya jika belum ada
-- ============================================================================
create table if not exists public.withdrawals (
  id text primary key,
  tukang_id uuid not null,
  amount integer not null check (amount > 0),
  account text not null,
  status text not null default 'MENUNGGU'
    check (status in ('MENUNGGU', 'DISETUJUI', 'DITOLAK')),
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists withdrawals_tukang_id_idx on public.withdrawals (tukang_id);
create unique index if not exists withdrawals_idempotency_key_idx
  on public.withdrawals (idempotency_key)
  where idempotency_key is not null;

-- ============================================================================
-- 4. FUNGSI BANTUAN (SECURITY DEFINER agar tidak rekursi RLS)
-- ============================================================================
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

-- ============================================================================
-- 5. PROFIL OTOMATIS SAAT PENDAFTARAN (trigger pada auth.users)
--    Role yang diterima dari signup hanya CLIENT atau TUKANG.
--    ADMIN tidak pernah bisa dipilih saat registrasi publik.
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    case
      when new.raw_user_meta_data ->> 'role' = 'TUKANG' then 'TUKANG'
      when new.raw_user_meta_data ->> 'role' = 'CLIENT' then 'CLIENT'
      else 'CLIENT'
    end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profil untuk pengguna yang sudah ada di auth.users tetapi belum punya profil
insert into public.profiles (id, email, full_name, role)
select
  u.id,
  u.email,
  coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(u.email, ''), '@', 1)),
  case
    when u.raw_user_meta_data ->> 'role' = 'TUKANG' then 'TUKANG'
    when u.raw_user_meta_data ->> 'role' = 'ADMIN' then 'ADMIN'
    when u.raw_user_meta_data ->> 'role' = 'CLIENT' then 'CLIENT'
    else 'CLIENT'
  end
from auth.users u
left join public.profiles p on p.id = u.id
where p.id is null
on conflict (id) do nothing;

-- ============================================================================
-- 6. PERLINDUNGAN ROLE: user login TIDAK BISA mengubah role sendiri menjadi ADMIN
--    (ubah role hanya lewat SQL Editor / service_role)
-- ============================================================================
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role is distinct from old.role then
    if auth.jwt() is not null
       and coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
      raise exception 'Role tidak dapat diubah oleh pengguna';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_role on public.profiles;
create trigger protect_profile_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

-- ============================================================================
-- 6B. PERLINDUNGAN KOLOM SENSITIF ORDERS (pelengkap RLS)
--     RLS membatasi baris; trigger ini membatasi kolom/transisi status.
--     Catatan hak akses:
--     - service_role / SQL Editor (JWT null atau role service_role): bypass untuk administrasi.
--     - ADMIN aplikasi (profiles.role = ADMIN lewat sesi user): boleh update operasional,
--       TETAPI tetap tidak boleh mengubah kolom immutable sensitif di bawah.
--     - CLIENT/TUKANG: hanya transisi sempit sesuai alur aplikasi.
-- ============================================================================
create or replace function public.protect_order_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
begin
  -- service_role / SQL Editor (tanpa JWT) diizinkan untuk administrasi
  if jwt_role = 'service_role' or auth.jwt() is null then
    return new;
  end if;

  -- Kolom immutable untuk user aplikasi biasa (termasuk admin via app)
  if new.id is distinct from old.id
    or new.idempotency_key is distinct from old.idempotency_key
    or new.customer_id is distinct from old.customer_id
    or new.customer_name is distinct from old.customer_name
    or new.category is distinct from old.category
    or new.category_label is distinct from old.category_label
    or new.description is distinct from old.description
    or new.address is distinct from old.address
    or new.schedule is distinct from old.schedule
    or new.cost_breakdown is distinct from old.cost_breakdown
    or new.total_cost is distinct from old.total_cost
    or new.created_at is distinct from old.created_at
  then
    raise exception 'Kolom pesanan ini tidak dapat diubah';
  end if;

  -- Admin aplikasi: boleh update operasional terbatas, tapi bukan kolom sensitif di atas
  if public.is_admin() then
    return new;
  end if;

  -- CUSTOMER: konfirmasi serah terima, atau bump updated_at pasca ulasan (SELESAI)
  if auth.uid() = old.customer_id then
    -- izinkan update updated_at-only saat SELESAI (dipakai submitOrderReview)
    if old.status = 'SELESAI' and new.status = 'SELESAI'
      and new.tukang_id is not distinct from old.tukang_id
      and new.tukang_name is not distinct from old.tukang_name
      and new.checklist is not distinct from old.checklist
      and new.notas is not distinct from old.notas
      and new.handover is not distinct from old.handover
    then
      return new;
    end if;

    if old.status <> 'MENUNGGU_SERAH_TERIMA' or new.status <> 'SELESAI' then
      raise exception 'Pelanggan hanya dapat mengonfirmasi serah terima';
    end if;
    if new.tukang_id is distinct from old.tukang_id
      or new.tukang_name is distinct from old.tukang_name
      or new.checklist is distinct from old.checklist
      or new.notas is distinct from old.notas
    then
      raise exception 'Pelanggan tidak boleh mengubah data pengerjaan';
    end if;
    if new.handover is null then
      raise exception 'Data serah terima tidak valid';
    end if;
    if (new.handover ->> 'submittedAt') is distinct from (old.handover ->> 'submittedAt')
      or (new.handover ->> 'submittedBy') is distinct from (old.handover ->> 'submittedBy')
      or (new.handover ->> 'submittedByName') is distinct from (old.handover ->> 'submittedByName')
    then
      raise exception 'Data pengajuan serah terima tidak boleh diubah pelanggan';
    end if;
    if (new.handover ->> 'confirmedBy') is distinct from auth.uid()::text then
      raise exception 'Konfirmasi serah terima harus oleh pemilik pesanan';
    end if;
    return new;
  end if;

  -- TUKANG: klaim order tersedia, atau update order yang ditugaskan
  if public.is_tukang() then
    -- Klaim order tersedia
    if old.tukang_id is null and old.status = 'MENUNGGU_TUKANG' then
      if new.tukang_id is distinct from auth.uid() then
        raise exception 'Tukang hanya dapat mengklaim pesanan untuk dirinya sendiri';
      end if;
      if new.status <> 'DITERIMA' then
        raise exception 'Klaim pesanan harus mengubah status ke DITERIMA';
      end if;
      if new.checklist is distinct from old.checklist
        or new.notas is distinct from old.notas
        or new.handover is distinct from old.handover
      then
        raise exception 'Klaim pesanan tidak boleh mengubah data pengerjaan';
      end if;
      return new;
    end if;

    -- Update order milik sendiri
    if old.tukang_id = auth.uid() then
      if new.tukang_id is distinct from old.tukang_id then
        raise exception 'Tukang tidak boleh memindahkan kepemilikan pesanan';
      end if;
      if old.status in ('DITERIMA', 'DALAM_PENGERJAAN') and new.status = 'DALAM_PENGERJAAN' then
        if new.handover is distinct from old.handover then
          raise exception 'Handover tidak boleh diubah saat progres';
        end if;
        return new;
      end if;
      if old.status in ('DITERIMA', 'DALAM_PENGERJAAN') and new.status = 'MENUNGGU_SERAH_TERIMA' then
        if new.handover is null then
          raise exception 'Data serah terima wajib diisi';
        end if;
        if (new.handover ->> 'submittedBy') is distinct from auth.uid()::text then
          raise exception 'Pengajuan serah terima harus oleh tukang yang ditugaskan';
        end if;
        return new;
      end if;
      raise exception 'Transisi status pesanan tidak diizinkan untuk tukang';
    end if;
  end if;

  raise exception 'Perubahan pesanan tidak diizinkan';
end;
$$;

drop trigger if exists protect_order_changes on public.orders;
create trigger protect_order_changes
  before update on public.orders
  for each row execute function public.protect_order_changes();

-- ============================================================================
-- 6C. PERLINDUNGAN WITHDRAWALS (pelengkap RLS)
--     Tukang tidak boleh mengubah status/nominal penarikan.
--     Hanya admin aplikasi (JWT user dengan role ADMIN) atau service_role/SQL Editor
--     yang boleh memproses update status withdrawal.
-- ============================================================================
create or replace function public.protect_withdrawal_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
begin
  -- service_role / SQL Editor (tanpa JWT user aplikasi) diizinkan untuk administrasi
  if jwt_role = 'service_role' or auth.jwt() is null then
    return new;
  end if;
  -- ADMIN aplikasi (profile role ADMIN) boleh memproses persetujuan/penolakan
  if public.is_admin() then
    return new;
  end if;
  -- User biasa (termasuk tukang) tidak boleh update withdrawal.
  raise exception 'Penarikan hanya dapat diproses oleh admin';
end;
$$;

drop trigger if exists protect_withdrawal_changes on public.withdrawals;
create trigger protect_withdrawal_changes
  before update on public.withdrawals
  for each row execute function public.protect_withdrawal_changes();

-- ============================================================================
-- 7. ROW LEVEL SECURITY - profiles
--    Ganti policy lama yang terbukti ada agar definisi final pasti terpasang.
-- ============================================================================
alter table public.profiles enable row level security;

-- Drop policy lama (nama persis dari pemeriksaan aktual)
drop policy if exists "Admins can manage profiles" on public.profiles;
drop policy if exists "Admins can view all profiles" on public.profiles;
drop policy if exists "Users can update own profile" on public.profiles;
drop policy if exists "Users can view own profile" on public.profiles;
-- Drop juga nama policy baru sebelumnya (idempotensi jika versi lama migrasi ini sudah jalan)
drop policy if exists "profiles_select_own" on public.profiles;
drop policy if exists "profiles_update_own" on public.profiles;
drop policy if exists "profiles_insert_admin" on public.profiles;
drop policy if exists "profiles_delete_admin" on public.profiles;
drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_admin_all" on public.profiles;

-- SELECT: user baca profil sendiri, admin baca semua
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id or public.is_admin());

-- UPDATE: user hanya update profil sendiri (role dilindungi trigger)
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id or public.is_admin())
  with check (auth.uid() = id or public.is_admin());

-- INSERT: hanya admin/service context; user biasa dibuat via trigger handle_new_user
create policy "profiles_insert_admin"
  on public.profiles for insert
  with check (public.is_admin());

-- DELETE: hanya admin
create policy "profiles_delete_admin"
  on public.profiles for delete
  using (public.is_admin());

-- Catatan: tidak ada policy INSERT/UPDATE/DELETE untuk user biasa.
-- Kenaikan role ke ADMIN diblokir oleh trigger protect_profile_role.

-- ============================================================================
-- 8. ROW LEVEL SECURITY - orders
--    Ganti policy lama yang terbukti ada agar definisi final pasti terpasang.
--    Policy "Workers can update assigned orders" lama TERLALU LUAS -> diganti.
-- ============================================================================
alter table public.orders enable row level security;

-- Drop policy lama (nama persis)
drop policy if exists "Admins can manage all orders" on public.orders;
drop policy if exists "Customers can confirm handover" on public.orders;
drop policy if exists "Customers can create own orders" on public.orders;
drop policy if exists "Customers can view own orders" on public.orders;
drop policy if exists "Workers can accept available orders" on public.orders;
drop policy if exists "Workers can update assigned orders" on public.orders;
drop policy if exists "Workers can view available orders" on public.orders;
-- Drop nama policy baru sebelumnya (idempotensi)
drop policy if exists "orders_select" on public.orders;
drop policy if exists "orders_insert" on public.orders;
drop policy if exists "orders_update" on public.orders;
drop policy if exists "orders_delete_admin" on public.orders;

-- SELECT: customer miliknya, tukang yang ditugaskan, tukang lihat job tersedia, admin semua
create policy "orders_select"
  on public.orders for select
  using (
    customer_id = auth.uid()
    or tukang_id = auth.uid()
    or (tukang_id is null and status = 'MENUNGGU_TUKANG' and public.is_tukang())
    or public.is_admin()
  );

-- INSERT: hanya customer, untuk dirinya sendiri, status awal, belum ada tukang; admin boleh untuk administrasi
create policy "orders_insert"
  on public.orders for insert
  with check (
    (
      customer_id = auth.uid()
      and tukang_id is null
      and status = 'MENUNGGU_TUKANG'
    )
    or public.is_admin()
  );

-- UPDATE: 3 jalur sempit (customer konfirmasi / tukang klaim+kerja / admin)
-- Batasan kolom/transisi dipaksa oleh trigger protect_order_changes.
create policy "orders_update"
  on public.orders for update
  using (
    -- Customer: konfirmasi serah terima (MENUNGGU_SERAH_TERIMA) atau
    -- bump updated_at setelah ulasan (SELESAI) - dibatasi trigger (updated_at-only).
    (customer_id = auth.uid() and status in ('MENUNGGU_SERAH_TERIMA', 'SELESAI'))
    -- Tukang: klaim order tersedia
    or (tukang_id is null and status = 'MENUNGGU_TUKANG' and public.is_tukang())
    -- Tukang: update order yang sudah ditugaskan ke dirinya (hanya status kerja aktif)
    or (tukang_id = auth.uid() and public.is_tukang() and status in ('DITERIMA', 'DALAM_PENGERJAAN'))
    -- Admin
    or public.is_admin()
  )
  with check (
    -- Customer: hasil konfirmasi serah terima atau updated_at bump pasca-ulasan
    (customer_id = auth.uid() and status = 'SELESAI')
    -- Tukang: hasil klaim (DITERIMA, milik sendiri)
    or (tukang_id = auth.uid() and status = 'DITERIMA' and public.is_tukang())
    -- Tukang: progres/serah terima pada order miliknya
    or (tukang_id = auth.uid() and status in ('DITERIMA', 'DALAM_PENGERJAAN', 'MENUNGGU_SERAH_TERIMA') and public.is_tukang())
    -- Admin
    or public.is_admin()
  );

-- DELETE: hanya admin (tidak ada kebutuhan app untuk delete order)
create policy "orders_delete_admin"
  on public.orders for delete
  using (public.is_admin());

-- ============================================================================
-- 9. ROW LEVEL SECURITY - reviews
-- ============================================================================
alter table public.reviews enable row level security;

drop policy if exists "Anyone can view reviews" on public.reviews;
drop policy if exists "Customers can create reviews" on public.reviews;
drop policy if exists "reviews_select" on public.reviews;
drop policy if exists "reviews_insert" on public.reviews;
drop policy if exists "reviews_admin_all" on public.reviews;

-- SELECT: publik (sesuai perilaku lama "Anyone can view reviews") agar rating tampil
create policy "reviews_select"
  on public.reviews for select
  using (true);

-- INSERT: hanya customer pemilik order yang SELESAI, dan order_id cocok
create policy "reviews_insert"
  on public.reviews for insert
  with check (
    customer_id = auth.uid()
    and exists (
      select 1 from public.orders o
      where o.id = reviews.order_id
        and o.customer_id = auth.uid()
        and o.status = 'SELESAI'
    )
  );

-- Tidak ada policy UPDATE/DELETE untuk user biasa (ulasan immutable).

-- ============================================================================
-- 10. ROW LEVEL SECURITY - categories
-- ============================================================================
alter table public.categories enable row level security;

drop policy if exists "Admins can manage categories" on public.categories;
drop policy if exists "Everyone can view active categories" on public.categories;
drop policy if exists "categories_select_all" on public.categories;
drop policy if exists "categories_select" on public.categories;
drop policy if exists "categories_admin_insert" on public.categories;
drop policy if exists "categories_admin_update" on public.categories;
drop policy if exists "categories_admin_delete" on public.categories;
drop policy if exists "categories_insert_admin" on public.categories;
drop policy if exists "categories_update_admin" on public.categories;
drop policy if exists "categories_delete_admin" on public.categories;

-- SELECT: publik boleh baca kategori aktif; admin boleh baca semua
create policy "categories_select"
  on public.categories for select
  using (is_active = true or public.is_admin());

-- Tulis hanya admin
create policy "categories_insert_admin"
  on public.categories for insert
  with check (public.is_admin());

create policy "categories_update_admin"
  on public.categories for update
  using (public.is_admin())
  with check (public.is_admin());

create policy "categories_delete_admin"
  on public.categories for delete
  using (public.is_admin());

-- ============================================================================
-- 11. ROW LEVEL SECURITY - withdrawals
--     Tidak ada policy lama yang diketahui; tetap idempoten.
-- ============================================================================
alter table public.withdrawals enable row level security;

drop policy if exists "withdrawals_select" on public.withdrawals;
drop policy if exists "withdrawals_insert" on public.withdrawals;
drop policy if exists "withdrawals_update" on public.withdrawals;
drop policy if exists "withdrawals_update_admin" on public.withdrawals;
drop policy if exists "withdrawals_delete_admin" on public.withdrawals;

-- SELECT: tukang lihat miliknya, admin lihat semua
create policy "withdrawals_select"
  on public.withdrawals for select
  using (tukang_id = auth.uid() or public.is_admin());

-- INSERT: tukang hanya bisa buat penarikan untuk dirinya sendiri, status awal MENUNGGU
create policy "withdrawals_insert"
  on public.withdrawals for insert
  with check (
    tukang_id = auth.uid()
    and public.is_tukang()
    and status = 'MENUNGGU'
  );

-- UPDATE: hanya admin (persetujuan/penolakan). Trigger juga memblok non-admin.
create policy "withdrawals_update_admin"
  on public.withdrawals for update
  using (public.is_admin())
  with check (public.is_admin());

-- DELETE: hanya admin
create policy "withdrawals_delete_admin"
  on public.withdrawals for delete
  using (public.is_admin());

-- ============================================================================
-- SELESAI. Verifikasi setelah menjalankan:
--   select id, email, full_name, role from public.profiles order by created_at;
--   select policyname, cmd from pg_policies where schemaname='public' and tablename in ('profiles','orders','reviews','categories','withdrawals') order by tablename, cmd, policyname;
-- ============================================================================
