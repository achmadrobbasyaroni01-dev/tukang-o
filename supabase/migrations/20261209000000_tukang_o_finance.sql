-- ============================================================================
-- TUKANG O - Sistem Keuangan (membership, deposit, biaya layanan, transaksi tunai)
-- Idempoten (aman diulang). TIDAK ADA SQL DESTRUKTIF:
--   - Tidak menghapus tabel, kolom, data, akun, atau pesanan.
--   - Hanya CREATE TABLE/INDEX/POLICY/FUNCTION baru dan ALTER TABLE ADD COLUMN.
-- Jalankan di Supabase SQL Editor setelah migration sebelumnya.
--
-- Sumber aturan bisnis:
--   - Membership  : Rp30.000 / bulan (wajib untuk menerima pekerjaan)
--   - Deposit min : Rp2.000 (sumber pemotongan biaya layanan)
--   - Biaya layanan platform: Rp2.000 / transaksi selesai
--   - Pembayaran  : tunai pelanggan -> tukang (tanpa payment gateway)
--
-- Saldo wallet TIDAK dapat diubah langsung oleh client. Semua perubahan saldo
-- hanya melalui fungsi SECURITY DEFINER di bawah, yang selalu menulis ledger
-- wallet_transactions dalam transaksi database yang sama (atomic).
-- ============================================================================

-- ============================================================================
-- 1. PROFILES: kolom is_active (soft delete) + perlindungan kolom
-- ============================================================================
alter table public.profiles add column if not exists is_active boolean not null default true;

-- Perluas trigger yang sudah ada: selain approval_status, is_active juga
-- hanya boleh diubah admin (atau service_role / SQL Editor).
create or replace function public.protect_approval_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.approval_status is distinct from old.approval_status
     or new.is_active is distinct from old.is_active then
    if auth.jwt() is not null
       and coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
      if not public.is_admin() then
        raise exception 'Hanya admin yang dapat mengubah status akun';
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- ============================================================================
-- 2. TABEL MEMBERSHIP
-- ============================================================================
create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  tukang_id uuid not null unique references public.profiles (id) on delete cascade,
  plan_name text not null default 'Membership Bulanan',
  amount integer not null default 30000 check (amount >= 0),
  status text not null default 'INACTIVE' check (status in ('ACTIVE', 'EXPIRED', 'INACTIVE')),
  started_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists memberships_expires_at_idx on public.memberships (expires_at);

create table if not exists public.membership_payments (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references public.memberships (id) on delete cascade,
  tukang_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null check (amount > 0),
  payment_method text not null default 'TRANSFER',
  note text,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  rejection_reason text,
  verified_by uuid references public.profiles (id),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists membership_payments_tukang_idx on public.membership_payments (tukang_id, created_at desc);
-- Satu pengajuan membership pending per tukang.
create unique index if not exists membership_payments_one_pending_idx
  on public.membership_payments (tukang_id) where status = 'PENDING';

-- ============================================================================
-- 3. TABEL WALLET DEPOSIT + LEDGER
-- ============================================================================
create table if not exists public.tukang_wallets (
  id uuid primary key default gen_random_uuid(),
  tukang_id uuid not null unique references public.profiles (id) on delete cascade,
  balance integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  wallet_id uuid not null references public.tukang_wallets (id) on delete cascade,
  tukang_id uuid not null references public.profiles (id) on delete cascade,
  transaction_type text not null check (transaction_type in ('DEPOSIT', 'SERVICE_FEE', 'ADJUSTMENT', 'REFUND')),
  amount integer not null check (amount <> 0),
  balance_before integer not null check (balance_before >= 0),
  balance_after integer not null check (balance_after >= 0),
  reference_id text,
  description text,
  status text not null default 'POSTED' check (status in ('POSTED', 'VOID')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint wallet_transactions_balance_check check (balance_after = balance_before + amount)
);

create index if not exists wallet_transactions_tukang_idx on public.wallet_transactions (tukang_id, created_at desc);
create index if not exists wallet_transactions_type_idx on public.wallet_transactions (transaction_type, created_at desc);
-- Idempotensi: satu SERVICE_FEE per order, satu DEPOSIT per topup.
create unique index if not exists wallet_transactions_reference_unique_idx
  on public.wallet_transactions (transaction_type, reference_id)
  where reference_id is not null;

create table if not exists public.deposit_topups (
  id uuid primary key default gen_random_uuid(),
  tukang_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null check (amount > 0),
  payment_method text not null default 'TRANSFER',
  payment_proof text,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  rejection_reason text,
  verified_by uuid references public.profiles (id),
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists deposit_topups_tukang_idx on public.deposit_topups (tukang_id, created_at desc);
create unique index if not exists deposit_topups_one_pending_idx
  on public.deposit_topups (tukang_id) where status = 'PENDING';

-- ============================================================================
-- 4. TABEL TRANSAKSI KEUANGAN PESANAN (pendapatan platform vs uang jasa tukang)
-- ============================================================================
create table if not exists public.finance_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  tukang_id uuid not null references public.profiles (id),
  customer_id uuid not null references public.profiles (id),
  service_amount integer not null check (service_amount >= 0),
  platform_fee integer not null default 2000 check (platform_fee >= 0),
  total_amount integer not null check (total_amount = service_amount + platform_fee),
  payment_method text not null default 'CASH' check (payment_method in ('CASH')),
  payment_status text not null default 'PENDING' check (payment_status in ('PENDING', 'CASH_CONFIRMED', 'PAID')),
  cash_confirmed_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists finance_transactions_tukang_idx on public.finance_transactions (tukang_id, created_at desc);
create index if not exists finance_transactions_customer_idx on public.finance_transactions (customer_id, created_at desc);
create index if not exists finance_transactions_status_idx on public.finance_transactions (payment_status, created_at desc);

-- ============================================================================
-- 5. LOG AKTIVITAS ADMIN
-- ============================================================================
create table if not exists public.admin_activity_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles (id),
  action text not null,
  target_type text,
  target_id text,
  description text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_activity_logs_created_idx on public.admin_activity_logs (created_at desc);
create index if not exists admin_activity_logs_admin_idx on public.admin_activity_logs (admin_id, created_at desc);

-- ============================================================================
-- 6. ROW LEVEL SECURITY
--    Pola: baca sesuai pemilik/role; TULIS hanya lewat RPC SECURITY DEFINER.
-- ============================================================================
alter table public.memberships enable row level security;
alter table public.membership_payments enable row level security;
alter table public.tukang_wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.deposit_topups enable row level security;
alter table public.finance_transactions enable row level security;
alter table public.admin_activity_logs enable row level security;

drop policy if exists "memberships_select" on public.memberships;
create policy "memberships_select"
  on public.memberships for select
  using (tukang_id = auth.uid() or public.is_admin());

drop policy if exists "membership_payments_select" on public.membership_payments;
create policy "membership_payments_select"
  on public.membership_payments for select
  using (tukang_id = auth.uid() or public.is_admin());

drop policy if exists "tukang_wallets_select" on public.tukang_wallets;
create policy "tukang_wallets_select"
  on public.tukang_wallets for select
  using (tukang_id = auth.uid() or public.is_admin());

drop policy if exists "wallet_transactions_select" on public.wallet_transactions;
create policy "wallet_transactions_select"
  on public.wallet_transactions for select
  using (tukang_id = auth.uid() or public.is_admin());

drop policy if exists "deposit_topups_select" on public.deposit_topups;
create policy "deposit_topups_select"
  on public.deposit_topups for select
  using (tukang_id = auth.uid() or public.is_admin());

drop policy if exists "finance_transactions_select" on public.finance_transactions;
create policy "finance_transactions_select"
  on public.finance_transactions for select
  using (customer_id = auth.uid() or tukang_id = auth.uid() or public.is_admin());

drop policy if exists "admin_activity_logs_select" on public.admin_activity_logs;
create policy "admin_activity_logs_select"
  on public.admin_activity_logs for select
  using (public.is_admin());

-- Tidak ada policy INSERT/UPDATE/DELETE untuk tabel di atas.
-- Artinya hanya SECURITY DEFINER function / service_role yang dapat menulis.

-- ============================================================================
-- 6B. PENGAMAN SETTLEMENT
--     Pesanan tidak boleh berubah menjadi SELESAI dari sisi aplikasi sebelum
--     tagihannya PAID (biaya layanan sudah dipotong & pendapatan platform
--     tercatat oleh customer_settle_order). Ini menutup celah pelanggan yang
--     memanggil REST API langsung tanpa melewati RPC.
--     service_role / SQL Editor tetap dapat melakukan perbaikan manual.
-- ============================================================================
create or replace function public.enforce_order_settlement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'SELESAI' and old.status is distinct from 'SELESAI' then
    if coalesce(auth.jwt() ->> 'role', '') = 'service_role' or auth.jwt() is null then
      return new;
    end if;
    if not exists (
      select 1 from public.finance_transactions f
      where f.order_id = new.id and f.payment_status = 'PAID'
    ) then
      raise exception 'Pesanan hanya dapat diselesaikan setelah pembayaran tunai dikonfirmasi dan biaya layanan dipotong';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_order_settlement on public.orders;
create trigger enforce_order_settlement
  before update on public.orders
  for each row execute function public.enforce_order_settlement();

-- ============================================================================
-- 7. LOG AKTIVITAS ADMIN OTOMATIS (trigger pada tabel lama yang dikelola admin)
-- ============================================================================
create or replace function public.log_admin_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  v_target_id text;
  v_action text;
  v_description text;
begin
  -- Hanya admin aplikasi atau service_role/SQL Editor yang dicatat.
  if v_actor is null and v_jwt_role <> 'service_role' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if v_actor is not null and not public.is_admin() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- Untuk profiles, catat hanya perubahan yang berarti.
  if tg_table_name = 'profiles' and tg_op = 'UPDATE' then
    if new.approval_status is not distinct from old.approval_status
       and new.is_active is not distinct from old.is_active
       and new.role is not distinct from old.role then
      return new;
    end if;
  end if;

  -- Untuk withdrawals, catat hanya perubahan status.
  if tg_table_name = 'withdrawals' and tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then
      return new;
    end if;
  end if;

  v_target_id := case
    when tg_op = 'DELETE' then to_jsonb(old) ->> 'id'
    else to_jsonb(new) ->> 'id'
  end;
  v_action := lower(tg_op) || '_' || tg_table_name;
  v_description := tg_op || ' pada ' || tg_table_name || ' (' || coalesce(v_target_id, '-') || ')';

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
  values (
    v_actor,
    v_action,
    tg_table_name,
    v_target_id,
    v_description,
    case
      when tg_op = 'DELETE' then jsonb_build_object('old', to_jsonb(old))
      when tg_op = 'UPDATE' then jsonb_build_object('old', to_jsonb(old), 'new', to_jsonb(new))
      else jsonb_build_object('new', to_jsonb(new))
    end
  );

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

drop trigger if exists log_admin_activity_profiles on public.profiles;
create trigger log_admin_activity_profiles
  after update on public.profiles
  for each row execute function public.log_admin_activity();

drop trigger if exists log_admin_activity_categories on public.categories;
create trigger log_admin_activity_categories
  after insert or update or delete on public.categories
  for each row execute function public.log_admin_activity();

drop trigger if exists log_admin_activity_withdrawals on public.withdrawals;
create trigger log_admin_activity_withdrawals
  after update on public.withdrawals
  for each row execute function public.log_admin_activity();

-- ============================================================================
-- 8. RPC KEUANGAN
--    Semua SECURITY DEFINER: search_path kosong, validasi server-side,
--    lock baris (FOR UPDATE), dan idempotensi lewat unique constraint.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 8.1 TUKANG MENERIMA PESANAN
--     Syarat: akun aktif, tukang approved, membership aktif, deposit cukup,
--     pesanan tersedia. Deposit direservasi Rp2.000 per order aktif sehingga
--     satu saldo tidak dapat menjamin banyak order sekaligus.
-- ---------------------------------------------------------------------------
create or replace function public.tukang_accept_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_membership public.memberships%rowtype;
  v_wallet public.tukang_wallets%rowtype;
  v_order public.orders%rowtype;
  v_active_orders integer := 0;
  v_required integer := 0;
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil tukang tidak ditemukan';
  end if;
  if lower(coalesce(v_profile.role, '')) <> 'tukang' then
    raise exception 'Hanya akun tukang yang dapat menerima pekerjaan';
  end if;
  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun Anda dinonaktifkan. Hubungi admin Tukang O.';
  end if;
  if coalesce(v_profile.approval_status, '') <> 'approved' then
    raise exception 'Akun tukang belum diverifikasi/disetujui admin';
  end if;

  select * into v_membership from public.memberships where tukang_id = v_uid for update;
  if not found or v_membership.expires_at is null or v_membership.expires_at <= now() then
    raise exception 'Membership aktif diperlukan untuk menerima pekerjaan';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_order.status <> 'MENUNGGU_TUKANG' or v_order.tukang_id is not null then
    raise exception 'Pesanan sudah tidak tersedia';
  end if;

  insert into public.tukang_wallets (tukang_id, balance)
  values (v_uid, 0)
  on conflict (tukang_id) do nothing;

  select * into v_wallet from public.tukang_wallets where tukang_id = v_uid for update;

  select count(*) into v_active_orders
  from public.orders
  where tukang_id = v_uid
    and status in ('DITERIMA', 'DALAM_PENGERJAAN', 'MENUNGGU_SERAH_TERIMA');

  v_required := 2000 * (v_active_orders + 1);
  if v_wallet.balance < v_required then
    raise exception 'Saldo deposit tidak mencukupi. Dibutuhkan % untuk % pekerjaan aktif. Silakan top-up deposit.', v_required, v_active_orders + 1;
  end if;

  update public.orders
  set tukang_id = v_uid,
      tukang_name = coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Tukang'),
      status = 'DITERIMA',
      updated_at = now()
  where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8.2 TUKANG MENGAJUKAN SERAH TERIMA + HARGA JASA FINAL
--     - Hanya tukang pemilik order.
--     - Checklist wajib lengkap.
--     - Membuat tagihan (finance_transactions) dengan biaya layanan Rp2.000.
--     - Status pembayaran CASH_CONFIRMED: tukang menyatakan uang tunai diterima.
--     - Unique order_id mencegah tagihan ganda.
-- ---------------------------------------------------------------------------
create or replace function public.tukang_submit_handover(p_order_id uuid, p_service_amount integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_order public.orders%rowtype;
  v_checklist jsonb;
  v_finance public.finance_transactions%rowtype;
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;
  if p_service_amount is null or p_service_amount <= 0 or p_service_amount > 1000000000 then
    raise exception 'Harga jasa tidak valid';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil tukang tidak ditemukan';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_order.tukang_id is distinct from v_uid then
    raise exception 'Pesanan ini bukan milik Anda';
  end if;

  select * into v_finance from public.finance_transactions where order_id = p_order_id;
  if found then
    -- Idempoten: pengajuan sebelumnya sudah tersimpan.
    return jsonb_build_object('ok', true, 'already_submitted', true, 'total_amount', v_finance.total_amount);
  end if;

  if v_order.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
    raise exception 'Status pesanan tidak memungkinkan pengajuan serah terima';
  end if;

  v_checklist := coalesce(v_order.checklist, '[]'::jsonb);
  if jsonb_typeof(v_checklist) <> 'array' or jsonb_array_length(v_checklist) = 0 then
    raise exception 'Checklist prosedur teknis belum diisi';
  end if;
  if exists (
    select 1 from jsonb_array_elements(v_checklist) as item
    where coalesce((item ->> 'done')::boolean, false) is not true
  ) then
    raise exception 'Selesaikan seluruh checklist prosedur teknis terlebih dahulu';
  end if;

  update public.orders
  set status = 'MENUNGGU_SERAH_TERIMA',
      handover = jsonb_build_object(
        'submittedAt', now(),
        'submittedBy', v_uid,
        'submittedByName', coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Tukang')
      ),
      updated_at = now()
  where id = p_order_id;

  insert into public.finance_transactions (
    order_id, tukang_id, customer_id, service_amount, platform_fee, total_amount,
    payment_method, payment_status, cash_confirmed_at
  )
  values (
    p_order_id, v_uid, v_order.customer_id, p_service_amount, 2000, p_service_amount + 2000,
    'CASH', 'CASH_CONFIRMED', now()
  );

  return jsonb_build_object('ok', true, 'already_submitted', false, 'total_amount', p_service_amount + 2000);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8.3 PELANGGAN MENGONFIRMASI SERAH TERIMA + MENYELESAIKAN KEUANGAN
--     Atomic:
--       - verifikasi kepemilikan & status
--       - pastikan tagihan ada dan pembayaran tunai sudah dikonfirmasi tukang
--       - potong deposit tepat satu kali (unique ledger reference order_id)
--       - catat pendapatan platform (finance_transactions PAID)
--       - ubah status pesanan menjadi SELESAI
-- ---------------------------------------------------------------------------
create or replace function public.customer_settle_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_order public.orders%rowtype;
  v_finance public.finance_transactions%rowtype;
  v_wallet public.tukang_wallets%rowtype;
  v_fee integer := 0;
  v_ledger_exists boolean := false;
  v_confirmed_at timestamptz := now();
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil pelanggan tidak ditemukan';
  end if;

  -- Kunci order: mencegah konfirmasi ganda / dua permintaan bersamaan.
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_order.customer_id is distinct from v_uid then
    raise exception 'Hanya pemilik pesanan yang dapat mengonfirmasi serah terima';
  end if;

  select * into v_finance from public.finance_transactions where order_id = p_order_id for update;
  if not found then
    raise exception 'Tagihan belum dibuat oleh tukang. Tunggu tukang menyelesaikan pekerjaan.';
  end if;
  if v_finance.tukang_id is distinct from v_order.tukang_id
     or v_finance.customer_id is distinct from v_order.customer_id then
    raise exception 'Data tagihan tidak konsisten dengan pesanan. Hubungi admin Tukang O.';
  end if;
  if v_finance.payment_status = 'PAID' then
    return jsonb_build_object('ok', true, 'already_settled', true);
  end if;
  if v_finance.cash_confirmed_at is null then
    raise exception 'Tukang belum mengonfirmasi pembayaran tunai diterima';
  end if;
  if v_order.status <> 'MENUNGGU_SERAH_TERIMA' then
    raise exception 'Pesanan tidak dalam status menunggu serah terima';
  end if;

  v_fee := v_finance.platform_fee;

  insert into public.tukang_wallets (tukang_id, balance)
  values (v_finance.tukang_id, 0)
  on conflict (tukang_id) do nothing;

  select * into v_wallet from public.tukang_wallets where tukang_id = v_finance.tukang_id for update;

  select exists (
    select 1 from public.wallet_transactions
    where transaction_type = 'SERVICE_FEE' and reference_id = p_order_id::text
  ) into v_ledger_exists;

  if not v_ledger_exists then
    if v_wallet.balance < v_fee then
      raise exception 'Saldo deposit tukang tidak mencukupi untuk biaya layanan. Hubungi admin Tukang O.';
    end if;

    insert into public.wallet_transactions (
      wallet_id, tukang_id, transaction_type, amount, balance_before, balance_after,
      reference_id, description, created_by
    )
    values (
      v_wallet.id, v_finance.tukang_id, 'SERVICE_FEE', -v_fee, v_wallet.balance, v_wallet.balance - v_fee,
      p_order_id::text, 'Biaya layanan aplikasi untuk pesanan ' || p_order_id::text, v_uid
    );

    update public.tukang_wallets
    set balance = balance - v_fee, updated_at = now()
    where id = v_wallet.id;
  end if;

  update public.finance_transactions
  set payment_status = 'PAID', paid_at = v_confirmed_at, updated_at = v_confirmed_at
  where id = v_finance.id;

  update public.orders
  set status = 'SELESAI',
      handover = coalesce(handover, '{}'::jsonb) || jsonb_build_object(
        'confirmedAt', v_confirmed_at,
        'confirmedBy', v_uid,
        'confirmedByName', coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Pelanggan')
      ),
      updated_at = v_confirmed_at
  where id = p_order_id;

  return jsonb_build_object(
    'ok', true,
    'already_settled', false,
    'platform_fee', v_fee,
    'service_amount', v_finance.service_amount,
    'total_amount', v_finance.total_amount
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 8.4 MEMBERSHIP: pengajuan tukang + verifikasi admin
-- ---------------------------------------------------------------------------
create or replace function public.tukang_request_membership_payment(
  p_payment_method text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_membership public.memberships%rowtype;
  v_payment_id uuid;
  v_method text := upper(coalesce(nullif(trim(p_payment_method), ''), 'TRANSFER'));
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found or lower(coalesce(v_profile.role, '')) <> 'tukang' then
    raise exception 'Hanya akun tukang yang dapat mengajukan membership';
  end if;
  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun Anda dinonaktifkan';
  end if;
  if v_method not in ('TRANSFER', 'TUNAI') then
    raise exception 'Metode pembayaran tidak valid (TRANSFER/TUNAI)';
  end if;

  insert into public.memberships (tukang_id, status)
  values (v_uid, 'INACTIVE')
  on conflict (tukang_id) do nothing;

  select * into v_membership from public.memberships where tukang_id = v_uid for update;

  begin
    insert into public.membership_payments (membership_id, tukang_id, amount, payment_method, note)
    values (v_membership.id, v_uid, 30000, v_method, nullif(trim(p_note), ''))
    returning id into v_payment_id;
  exception when unique_violation then
    raise exception 'Masih ada pengajuan membership yang menunggu verifikasi admin';
  end;

  return jsonb_build_object('ok', true, 'payment_id', v_payment_id);
end;
$$;

create or replace function public.admin_review_membership_payment(
  p_payment_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_payment public.membership_payments%rowtype;
  v_membership public.memberships%rowtype;
  v_base timestamptz;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Hanya admin yang dapat memverifikasi pembayaran membership';
  end if;

  select * into v_payment from public.membership_payments where id = p_payment_id for update;
  if not found then
    raise exception 'Pembayaran membership tidak ditemukan';
  end if;
  if v_payment.status <> 'PENDING' then
    raise exception 'Pembayaran membership sudah diproses sebelumnya';
  end if;

  if p_approve is not true then
    if nullif(trim(coalesce(p_reason, '')), '') is null then
      raise exception 'Alasan penolakan wajib diisi';
    end if;
    update public.membership_payments
    set status = 'REJECTED', rejection_reason = trim(p_reason), verified_by = v_uid, verified_at = now()
    where id = p_payment_id;

    insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description)
    values (v_uid, 'reject_membership_payment', 'membership_payments', p_payment_id::text,
            'Menolak pembayaran membership tukang ' || v_payment.tukang_id::text || ': ' || trim(p_reason));
    return jsonb_build_object('ok', true, 'status', 'REJECTED');
  end if;

  select * into v_membership from public.memberships where id = v_payment.membership_id for update;
  if not found then
    raise exception 'Data membership tidak ditemukan';
  end if;

  v_base := greatest(coalesce(v_membership.expires_at, now()), now());

  update public.memberships
  set status = 'ACTIVE',
      started_at = coalesce(started_at, now()),
      expires_at = v_base + interval '30 days',
      amount = 30000,
      updated_at = now()
  where id = v_membership.id
  returning * into v_membership;

  update public.membership_payments
  set status = 'APPROVED', verified_by = v_uid, verified_at = now()
  where id = p_payment_id;

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description)
  values (v_uid, 'approve_membership_payment', 'membership_payments', p_payment_id::text,
          'Menyetujui membership tukang ' || v_payment.tukang_id::text || ' s.d. ' || v_membership.expires_at::text);

  return jsonb_build_object('ok', true, 'status', 'APPROVED', 'expires_at', v_membership.expires_at);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8.5 DEPOSIT: pengajuan top-up tukang + verifikasi admin
-- ---------------------------------------------------------------------------
create or replace function public.tukang_request_deposit_topup(
  p_amount integer,
  p_payment_method text,
  p_payment_proof text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_topup_id uuid;
  v_method text := upper(coalesce(nullif(trim(p_payment_method), ''), 'TRANSFER'));
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found or lower(coalesce(v_profile.role, '')) <> 'tukang' then
    raise exception 'Hanya akun tukang yang dapat mengajukan top-up deposit';
  end if;
  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun Anda dinonaktifkan';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then
    raise exception 'Nominal top-up tidak valid';
  end if;
  if v_method not in ('TRANSFER', 'TUNAI') then
    raise exception 'Metode pembayaran tidak valid (TRANSFER/TUNAI)';
  end if;

  begin
    insert into public.deposit_topups (tukang_id, amount, payment_method, payment_proof)
    values (v_uid, p_amount, v_method, nullif(trim(p_payment_proof), ''))
    returning id into v_topup_id;
  exception when unique_violation then
    raise exception 'Masih ada pengajuan top-up yang menunggu verifikasi admin';
  end;

  return jsonb_build_object('ok', true, 'topup_id', v_topup_id);
end;
$$;

create or replace function public.admin_review_deposit_topup(
  p_topup_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_topup public.deposit_topups%rowtype;
  v_wallet public.tukang_wallets%rowtype;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Hanya admin yang dapat memverifikasi top-up deposit';
  end if;

  select * into v_topup from public.deposit_topups where id = p_topup_id for update;
  if not found then
    raise exception 'Pengajuan top-up tidak ditemukan';
  end if;
  if v_topup.status <> 'PENDING' then
    raise exception 'Pengajuan top-up sudah diproses sebelumnya';
  end if;

  if p_approve is not true then
    if nullif(trim(coalesce(p_reason, '')), '') is null then
      raise exception 'Alasan penolakan wajib diisi';
    end if;
    update public.deposit_topups
    set status = 'REJECTED', rejection_reason = trim(p_reason), verified_by = v_uid, verified_at = now()
    where id = p_topup_id;

    insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description)
    values (v_uid, 'reject_deposit_topup', 'deposit_topups', p_topup_id::text,
            'Menolak top-up deposit tukang ' || v_topup.tukang_id::text || ': ' || trim(p_reason));
    return jsonb_build_object('ok', true, 'status', 'REJECTED');
  end if;

  insert into public.tukang_wallets (tukang_id, balance)
  values (v_topup.tukang_id, 0)
  on conflict (tukang_id) do nothing;

  select * into v_wallet from public.tukang_wallets where tukang_id = v_topup.tukang_id for update;

  insert into public.wallet_transactions (
    wallet_id, tukang_id, transaction_type, amount, balance_before, balance_after,
    reference_id, description, created_by
  )
  values (
    v_wallet.id, v_topup.tukang_id, 'DEPOSIT', v_topup.amount, v_wallet.balance, v_wallet.balance + v_topup.amount,
    p_topup_id::text, 'Top-up deposit disetujui admin', v_uid
  );

  update public.tukang_wallets
  set balance = balance + v_topup.amount, updated_at = now()
  where id = v_wallet.id
  returning * into v_wallet;

  update public.deposit_topups
  set status = 'APPROVED', verified_by = v_uid, verified_at = now()
  where id = p_topup_id;

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description)
  values (v_uid, 'approve_deposit_topup', 'deposit_topups', p_topup_id::text,
          'Menyetujui top-up deposit tukang ' || v_topup.tukang_id::text || ' sebesar ' || v_topup.amount::text);

  return jsonb_build_object('ok', true, 'status', 'APPROVED', 'balance', v_wallet.balance);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8.6 ADMIN: penyesuaian saldo (tetap lewat ledger), aktivasi akun
-- ---------------------------------------------------------------------------
create or replace function public.admin_adjust_wallet(
  p_tukang_id uuid,
  p_amount integer,
  p_description text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_wallet public.tukang_wallets%rowtype;
  v_active_orders integer := 0;
  v_reserved integer := 0;
  v_new_balance integer;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Hanya admin yang dapat menyesuaikan saldo';
  end if;
  if p_amount is null or p_amount = 0 then
    raise exception 'Nominal penyesuaian tidak boleh nol';
  end if;
  if nullif(trim(coalesce(p_description, '')), '') is null then
    raise exception 'Deskripsi penyesuaian wajib diisi';
  end if;

  insert into public.tukang_wallets (tukang_id, balance)
  values (p_tukang_id, 0)
  on conflict (tukang_id) do nothing;

  select * into v_wallet from public.tukang_wallets where tukang_id = p_tukang_id for update;
  v_new_balance := v_wallet.balance + p_amount;
  if v_new_balance < 0 then
    raise exception 'Saldo tidak boleh negatif (saldo saat ini %)', v_wallet.balance;
  end if;

  select count(*) into v_active_orders
  from public.orders
  where tukang_id = p_tukang_id
    and status in ('DITERIMA', 'DALAM_PENGERJAAN', 'MENUNGGU_SERAH_TERIMA');
  v_reserved := 2000 * v_active_orders;
  if v_new_balance < v_reserved then
    raise exception 'Saldo tidak boleh di bawah deposit yang direservasi untuk % pekerjaan aktif (%)', v_active_orders, v_reserved;
  end if;

  insert into public.wallet_transactions (
    wallet_id, tukang_id, transaction_type, amount, balance_before, balance_after,
    reference_id, description, created_by
  )
  values (
    v_wallet.id, p_tukang_id, 'ADJUSTMENT', p_amount, v_wallet.balance, v_new_balance,
    null, trim(p_description), v_uid
  );

  update public.tukang_wallets
  set balance = v_new_balance, updated_at = now()
  where id = v_wallet.id;

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description)
  values (v_uid, 'adjust_wallet', 'tukang_wallets', p_tukang_id::text,
          'Penyesuaian saldo ' || p_amount::text || ': ' || trim(p_description));

  return jsonb_build_object('ok', true, 'balance', v_new_balance);
end;
$$;

create or replace function public.admin_set_user_active(p_user_id uuid, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Hanya admin yang dapat mengubah status akun';
  end if;
  if p_user_id = v_uid then
    raise exception 'Admin tidak dapat menonaktifkan akunnya sendiri';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'Pengguna tidak ditemukan';
  end if;
  if lower(coalesce(v_profile.role, '')) = 'admin' and p_active is not true then
    raise exception 'Akun admin tidak dapat dinonaktifkan dari panel';
  end if;

  update public.profiles set is_active = p_active where id = p_user_id;

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description)
  values (v_uid, case when p_active then 'activate_user' else 'deactivate_user' end, 'profiles', p_user_id::text,
          (case when p_active then 'Mengaktifkan' else 'Menonaktifkan' end) || ' akun ' || coalesce(v_profile.email, p_user_id::text));

  return jsonb_build_object('ok', true, 'is_active', p_active);
end;
$$;

-- ============================================================================
-- 9. HAK EKSEKUSI FUNCTION
--    anon TIDAK boleh memanggil RPC keuangan. authenticated + service_role boleh.
-- ============================================================================
revoke all on function public.tukang_accept_order(uuid) from public;
revoke all on function public.tukang_submit_handover(uuid, integer) from public;
revoke all on function public.customer_settle_order(uuid) from public;
revoke all on function public.tukang_request_membership_payment(text, text) from public;
revoke all on function public.admin_review_membership_payment(uuid, boolean, text) from public;
revoke all on function public.tukang_request_deposit_topup(integer, text, text) from public;
revoke all on function public.admin_review_deposit_topup(uuid, boolean, text) from public;
revoke all on function public.admin_adjust_wallet(uuid, integer, text) from public;
revoke all on function public.admin_set_user_active(uuid, boolean) from public;

grant execute on function public.tukang_accept_order(uuid) to authenticated, service_role;
grant execute on function public.tukang_submit_handover(uuid, integer) to authenticated, service_role;
grant execute on function public.customer_settle_order(uuid) to authenticated, service_role;
grant execute on function public.tukang_request_membership_payment(text, text) to authenticated, service_role;
grant execute on function public.admin_review_membership_payment(uuid, boolean, text) to authenticated, service_role;
grant execute on function public.tukang_request_deposit_topup(integer, text, text) to authenticated, service_role;
grant execute on function public.admin_review_deposit_topup(uuid, boolean, text) to authenticated, service_role;
grant execute on function public.admin_adjust_wallet(uuid, integer, text) to authenticated, service_role;
grant execute on function public.admin_set_user_active(uuid, boolean) to authenticated, service_role;

-- ============================================================================
-- SELESAI.
-- Verifikasi setelah menjalankan:
--   select tablename, rowsecurity from pg_tables where schemaname='public' and tablename in
--     ('memberships','membership_payments','tukang_wallets','wallet_transactions','deposit_topups','finance_transactions','admin_activity_logs');
--   select tablename, policyname, cmd from pg_policies where schemaname='public' and tablename in
--     ('memberships','membership_payments','tukang_wallets','wallet_transactions','deposit_topups','finance_transactions','admin_activity_logs') order by tablename, cmd;
--   select proname from pg_proc where proname in
--     ('tukang_accept_order','tukang_submit_handover','customer_settle_order',
--      'tukang_request_membership_payment','admin_review_membership_payment',
--      'tukang_request_deposit_topup','admin_review_deposit_topup',
--      'admin_adjust_wallet','admin_set_user_active');
-- ============================================================================
