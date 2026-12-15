begin;

-- ===========================================================================
-- M13 - Konfirmasi Pembayaran Tunai oleh Tukang, Laporan Pelanggan,
--       dan Pemeriksaan oleh Admin.
--
-- Acuan proposal Tukang O:
--   - Harga jasa final diinput tukang (tidak dihitung otomatis).
--   - Sistem menambahkan biaya layanan tetap Rp2.000.
--   - Pelanggan membayar tunai langsung kepada tukang.
--   - Tukang mengonfirmasi pembayaran diterima -> settlement (deposit
--     terpotong Rp2.000 satu kali) -> pesanan SELESAI.
--
-- Perlindungan pelanggan:
--   - Pelanggan dapat MELAPORKAN sudah membayar; laporan TIDAK menyelesaikan
--     pesanan secara otomatis.
--   - Admin memeriksa laporan dan dapat menyetujui (settlement), menolak,
--     atau meminta klarifikasi.
--   - Pelanggan TIDAK memiliki kewenangan settlement langsung.
--
-- Tidak mengubah migration lama. Dijalankan setelah:
--   20261211030000_fix_order_price_negotiation.sql (M11)
--   20261211040000_fix_order_price_trigger.sql (M12)
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. LAPORAN PEMBAYARAN TUNAI DARI PELANGGAN
-- ---------------------------------------------------------------------------
create table if not exists public.cash_payment_reports (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  customer_id uuid not null references public.profiles (id),
  tukang_id uuid references public.profiles (id),
  amount integer check (amount is null or amount >= 0),
  note text,
  status text not null default 'PENDING'
    check (status in ('PENDING', 'NEEDS_CLARIFICATION', 'APPROVED', 'REJECTED')),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  decision_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Satu laporan terbuka per pesanan (mencegah laporan ganda).
create unique index if not exists cash_payment_reports_one_open_idx
  on public.cash_payment_reports (order_id)
  where status in ('PENDING', 'NEEDS_CLARIFICATION');
create index if not exists cash_payment_reports_status_idx
  on public.cash_payment_reports (status, created_at desc);

alter table public.cash_payment_reports enable row level security;

drop policy if exists "cash_payment_reports_select" on public.cash_payment_reports;
create policy "cash_payment_reports_select"
  on public.cash_payment_reports for select
  using (
    customer_id = auth.uid()
    or tukang_id = auth.uid()
    or public.is_admin()
  );

-- Tulis hanya melalui RPC SECURITY DEFINER.
revoke all on table public.cash_payment_reports from anon;
revoke insert, update, delete on table public.cash_payment_reports from authenticated;

-- ---------------------------------------------------------------------------
-- 2. KONTEKS RPC SETTLEMENT (privat per-backend, pola sama dengan M12)
--    Hanya RPC SECURITY DEFINER yang dapat menulis; pengguna tidak punya grant.
-- ---------------------------------------------------------------------------
create table if not exists public._order_settlement_rpc_context (
  backend_pid integer primary key,
  order_id uuid not null,
  actor_id uuid not null,
  action text not null check (action in ('TUKANG_CONFIRM', 'ADMIN_APPROVE')),
  created_at timestamptz not null default now()
);

alter table public._order_settlement_rpc_context enable row level security;
revoke all on table public._order_settlement_rpc_context from public;
revoke all on table public._order_settlement_rpc_context from anon;
revoke all on table public._order_settlement_rpc_context from authenticated;

-- ---------------------------------------------------------------------------
-- 3. MESIN SETTLEMENT INTERNAL
--    Dipanggil hanya dari tukang_confirm_cash_payment() dan
--    admin_review_payment_report(). Idempotent:
--    - finance sudah PAID / pesanan SELESAI -> already_settled tanpa efek.
--    - ledger SERVICE_FEE unik per order -> biaya Rp2.000 hanya sekali.
-- ---------------------------------------------------------------------------
create or replace function public._settle_order_cash(
  p_order_id uuid,
  p_actor_id uuid,
  p_actor_name text,
  p_source text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_finance public.finance_transactions%rowtype;
  v_wallet public.tukang_wallets%rowtype;
  v_fee integer := 0;
  v_now timestamptz := now();
  v_ledger_exists boolean := false;
begin
  if p_source not in ('TUKANG_CONFIRM', 'ADMIN_APPROVE') then
    raise exception 'Sumber penyelesaian tidak valid';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;

  select * into v_finance from public.finance_transactions where order_id = p_order_id for update;
  if not found then
    raise exception 'Tagihan belum dibuat oleh tukang';
  end if;

  if v_finance.payment_status = 'PAID' or v_order.status = 'SELESAI' then
    return jsonb_build_object('ok', true, 'already_settled', true);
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
      p_order_id::text, 'Biaya layanan aplikasi untuk pesanan ' || p_order_id::text, p_actor_id
    );

    update public.tukang_wallets
    set balance = balance - v_fee, updated_at = v_now
    where id = v_wallet.id;
  end if;

  update public.finance_transactions
  set payment_status = 'PAID',
      cash_confirmed_at = coalesce(cash_confirmed_at, v_now),
      paid_at = v_now,
      updated_at = v_now
  where id = v_finance.id;

  insert into public._order_settlement_rpc_context (backend_pid, order_id, actor_id, action)
  values (pg_backend_pid(), p_order_id, p_actor_id, p_source)
  on conflict (backend_pid) do update
  set order_id = excluded.order_id,
      actor_id = excluded.actor_id,
      action = excluded.action,
      created_at = now();

  update public.orders
  set status = 'SELESAI',
      handover = coalesce(handover, '{}'::jsonb) || jsonb_build_object(
        'paymentConfirmedAt', v_now,
        'paymentConfirmedBy', p_actor_id,
        'paymentConfirmedByName', coalesce(nullif(p_actor_name, ''), 'Pengguna'),
        'settlementSource', p_source
      ),
      updated_at = v_now
  where id = p_order_id;

  delete from public._order_settlement_rpc_context where backend_pid = pg_backend_pid();

  return jsonb_build_object(
    'ok', true,
    'already_settled', false,
    'platform_fee', v_fee,
    'service_amount', v_finance.service_amount,
    'total_amount', v_finance.total_amount
  );
end;
$$;

revoke all on function public._settle_order_cash(uuid, uuid, text, text) from public;
revoke all on function public._settle_order_cash(uuid, uuid, text, text) from anon;
revoke all on function public._settle_order_cash(uuid, uuid, text, text) from authenticated;

-- ---------------------------------------------------------------------------
-- 4. TRIGGER ORDER: M12 + jalur settlement tukang, tanpa jalur settlement
--    pelanggan (pelanggan tidak berwenang menyelesaikan transaksi).
-- ---------------------------------------------------------------------------
create or replace function public.protect_order_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  v_rpc_action text;
  v_allowed text[];
  v_price_changed boolean;
  v_settle_action text;
begin
  -- service_role / SQL Editor (tanpa JWT) diizinkan untuk administrasi
  if jwt_role = 'service_role' or auth.jwt() is null then
    return new;
  end if;

  v_price_changed :=
    new.price_status is distinct from old.price_status
    or new.proposed_service_amount is distinct from old.proposed_service_amount
    or new.proposed_breakdown is distinct from old.proposed_breakdown
    or new.proposed_at is distinct from old.proposed_at
    or new.proposed_by is distinct from old.proposed_by
    or new.proposed_note is distinct from old.proposed_note
    or new.agreed_service_amount is distinct from old.agreed_service_amount
    or new.agreed_breakdown is distinct from old.agreed_breakdown
    or new.agreed_at is distinct from old.agreed_at
    or new.agreed_by is distinct from old.agreed_by
    or new.price_rejected_reason is distinct from old.price_rejected_reason
    or new.price_history is distinct from old.price_history
    or new.total_cost is distinct from old.total_cost
    or new.cost_breakdown is distinct from old.cost_breakdown;

  -- Handover: tukang mencatat harga final (proposal 2.3.4). Di sini hanya
  -- kolom status, handover, price_history, dan updated_at yang boleh berubah.
  if old.status in ('DITERIMA', 'DALAM_PENGERJAAN')
     and new.status = 'MENUNGGU_SERAH_TERIMA'
     and old.tukang_id = auth.uid()
     and (new.handover ->> 'submittedBy') is not distinct from auth.uid()::text
     and exists (
       select 1 from jsonb_array_elements(
         case when jsonb_typeof(new.price_history) = 'array' then new.price_history else '[]'::jsonb end
       ) h where h ->> 'type' = 'FINAL_PRICE'
     ) then
    v_allowed := array['status', 'handover', 'price_history', 'updated_at']::text[];
    if (to_jsonb(new) - v_allowed) is distinct from (to_jsonb(old) - v_allowed) then
      raise exception 'Perubahan kolom tidak diizinkan saat mencatat harga final';
    end if;
    return new;
  end if;

  select c.action into v_rpc_action
  from public._order_price_rpc_context c
  where c.backend_pid = pg_backend_pid()
    and c.order_id = old.id
  limit 1;

  if v_price_changed then
    if v_rpc_action is null then
      raise exception 'Perubahan harga hanya dapat dilakukan melalui RPC negosiasi harga';
    end if;

    if v_rpc_action = 'PROPOSE' then
      v_allowed := array[
        'price_status',
        'proposed_service_amount',
        'proposed_breakdown',
        'proposed_at',
        'proposed_by',
        'proposed_note',
        'price_rejected_reason',
        'price_history',
        'updated_at'
      ]::text[];
      if new.price_status is distinct from 'DIAJUKAN' then
        raise exception 'Status negosiasi harga tidak valid untuk pengajuan';
      end if;
      if old.status is distinct from 'DITERIMA' then
        raise exception 'Harga hanya dapat diajukan pada pesanan berstatus DITERIMA';
      end if;
      if old.tukang_id is distinct from auth.uid() or not exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and lower(p.role) = 'tukang'
          and p.approval_status = 'approved'
          and coalesce(p.is_active, true) = true
      ) then
        raise exception 'Akun tukang tidak berhak mengajukan harga pada pesanan ini';
      end if;
    elsif v_rpc_action = 'APPROVE' then
      v_allowed := array[
        'price_status',
        'agreed_service_amount',
        'agreed_breakdown',
        'agreed_at',
        'agreed_by',
        'price_rejected_reason',
        'price_history',
        'total_cost',
        'cost_breakdown',
        'updated_at'
      ]::text[];
      if new.price_status is distinct from 'DISEPAKATI' then
        raise exception 'Status negosiasi harga tidak valid untuk persetujuan';
      end if;
      if old.status is distinct from 'DITERIMA' then
        raise exception 'Harga hanya dapat disetujui saat pesanan berstatus DITERIMA';
      end if;
      if old.customer_id is distinct from auth.uid() or not exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and lower(p.role) = 'client'
          and coalesce(p.is_active, true) = true
      ) then
        raise exception 'Akun pelanggan tidak berhak menyetujui harga pada pesanan ini';
      end if;
    elsif v_rpc_action = 'REJECT' then
      v_allowed := array[
        'price_status',
        'price_rejected_reason',
        'price_history',
        'updated_at'
      ]::text[];
      if new.price_status is distinct from 'DITOLAK' then
        raise exception 'Status negosiasi harga tidak valid untuk penolakan';
      end if;
      if old.status is distinct from 'DITERIMA' then
        raise exception 'Harga hanya dapat ditolak saat pesanan berstatus DITERIMA';
      end if;
      if old.customer_id is distinct from auth.uid() or not exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and lower(p.role) = 'client'
          and coalesce(p.is_active, true) = true
      ) then
        raise exception 'Akun pelanggan tidak berhak menolak harga pada pesanan ini';
      end if;
    else
      raise exception 'Konteks RPC negosiasi harga tidak valid';
    end if;

    if (to_jsonb(new) - v_allowed) is distinct from (to_jsonb(old) - v_allowed) then
      raise exception 'Perubahan kolom tidak diizinkan untuk negosiasi harga';
    end if;
    if new.status is distinct from old.status then
      raise exception 'Status pesanan tidak boleh berubah saat negosiasi harga';
    end if;

    delete from public._order_price_rpc_context
    where backend_pid = pg_backend_pid()
      and order_id = old.id;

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

  -- CUSTOMER: pembatalan pesanan, atau bump updated_at pasca ulasan (SELESAI).
  -- Settlement pelanggan SENGAJA tidak diizinkan (hanya tukang/admin).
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

    if old.status = 'MENUNGGU_TUKANG' and new.status = 'DIBATALKAN' then
      if old.tukang_id is not null then
        raise exception 'Pesanan tidak dapat dibatalkan karena tukang sudah ditugaskan';
      end if;
      if new.tukang_id is distinct from old.tukang_id
        or new.tukang_name is distinct from old.tukang_name
        or new.checklist is distinct from old.checklist
        or new.notas is distinct from old.notas
        or new.handover is distinct from old.handover
      then
        raise exception 'Pembatalan tidak boleh mengubah data pengerjaan';
      end if;
      return new;
    end if;

    raise exception 'Pelanggan hanya dapat membatalkan pesanan atau mengirim ulasan';
  end if;

  -- TUKANG: klaim order tersedia, update order yang ditugaskan, atau
  -- menyelesaikan pembayaran tunai yang sudah diterima.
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

      -- Settlement setelah pembayaran tunai diterima (hanya dari RPC).
      if old.status = 'MENUNGGU_SERAH_TERIMA' and new.status = 'SELESAI' then
        select c.action into v_settle_action
        from public._order_settlement_rpc_context c
        where c.backend_pid = pg_backend_pid()
          and c.order_id = old.id
          and c.actor_id = auth.uid()
        limit 1;
        if v_settle_action is distinct from 'TUKANG_CONFIRM' then
          raise exception 'Penyelesaian pesanan harus melalui konfirmasi pembayaran oleh tukang';
        end if;
        v_allowed := array['status', 'handover', 'updated_at']::text[];
        if (to_jsonb(new) - v_allowed) is distinct from (to_jsonb(old) - v_allowed) then
          raise exception 'Perubahan kolom tidak diizinkan pada penyelesaian pembayaran';
        end if;
        if not exists (
          select 1 from public.finance_transactions f
          where f.order_id = old.id and f.payment_status = 'PAID'
        ) then
          raise exception 'Penyelesaian pesanan memerlukan settlement pembayaran';
        end if;
        if (new.handover ->> 'paymentConfirmedBy') is distinct from auth.uid()::text then
          raise exception 'Konfirmasi pembayaran harus oleh tukang yang ditugaskan';
        end if;
        delete from public._order_settlement_rpc_context
        where backend_pid = pg_backend_pid() and order_id = old.id;
        return new;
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

-- ---------------------------------------------------------------------------
-- 5. RPC: TUKANG MENGONFIRMASI PEMBAYARAN TUNAI (settlement utama)
-- ---------------------------------------------------------------------------
create or replace function public.tukang_confirm_cash_payment(p_order_id uuid)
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
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil tukang tidak ditemukan';
  end if;
  if lower(coalesce(v_profile.role, '')) <> 'tukang' then
    raise exception 'Hanya tukang yang dapat mengonfirmasi pembayaran';
  end if;
  if v_profile.approval_status <> 'approved' then
    raise exception 'Akun tukang belum disetujui admin';
  end if;
  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun tukang tidak aktif';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_order.tukang_id is distinct from v_uid then
    raise exception 'Pesanan ini bukan milik Anda';
  end if;

  if v_order.status = 'SELESAI' then
    return jsonb_build_object('ok', true, 'already_settled', true);
  end if;
  if v_order.status <> 'MENUNGGU_SERAH_TERIMA' then
    raise exception 'Pesanan belum diajukan serah terima';
  end if;

  select * into v_finance from public.finance_transactions where order_id = p_order_id;
  if not found then
    raise exception 'Tagihan belum dibuat. Selesaikan pengajuan serah terima terlebih dahulu';
  end if;

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
  values (
    v_uid, 'tukang_confirm_cash_payment', 'orders', p_order_id::text,
    'Tukang mengonfirmasi pembayaran tunai diterima',
    jsonb_build_object('total_amount', v_finance.total_amount)
  );

  v_result := public._settle_order_cash(
    p_order_id, v_uid,
    coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Tukang'),
    'TUKANG_CONFIRM'
  );

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. RPC: PELANGGAN MELAPORKAN SUDAH MEMBAYAR (tidak menyelesaikan pesanan)
-- ---------------------------------------------------------------------------
create or replace function public.customer_report_cash_payment(
  p_order_id uuid,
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
  v_order public.orders%rowtype;
  v_finance public.finance_transactions%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_report_id uuid;
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'Catatan laporan terlalu panjang';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil pelanggan tidak ditemukan';
  end if;
  if lower(coalesce(v_profile.role, '')) <> 'client' then
    raise exception 'Hanya akun pelanggan yang dapat melaporkan pembayaran';
  end if;
  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun pelanggan tidak aktif';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_order.customer_id is distinct from v_uid then
    raise exception 'Hanya pemilik pesanan yang dapat melaporkan pembayaran';
  end if;

  if v_order.status = 'SELESAI' then
    return jsonb_build_object('ok', true, 'already_settled', true);
  end if;
  if v_order.status <> 'MENUNGGU_SERAH_TERIMA' then
    raise exception 'Laporan hanya dapat dibuat setelah tukang mengajukan serah terima';
  end if;

  select * into v_finance from public.finance_transactions where order_id = p_order_id;
  if not found then
    raise exception 'Tagihan belum dibuat oleh tukang';
  end if;
  if v_finance.payment_status = 'PAID' then
    return jsonb_build_object('ok', true, 'already_settled', true);
  end if;

  begin
    insert into public.cash_payment_reports (order_id, customer_id, tukang_id, amount, note)
    values (p_order_id, v_uid, v_order.tukang_id, v_finance.total_amount, v_note)
    returning id into v_report_id;
  exception when unique_violation then
    raise exception 'Laporan sebelumnya untuk pesanan ini masih diproses admin';
  end;

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
  values (
    v_uid, 'customer_report_cash_payment', 'orders', p_order_id::text,
    'Pelanggan melaporkan sudah membayar tunai; menunggu pemeriksaan admin',
    jsonb_build_object('report_id', v_report_id, 'amount', v_finance.total_amount, 'note', v_note)
  );

  return jsonb_build_object('ok', true, 'report_id', v_report_id, 'status', 'PENDING');
end;
$$;

-- ---------------------------------------------------------------------------
-- 6B. RPC: PELANGGAN MELENGKAPI KLARIFIKASI LAPORAN YANG SAMA.
--     Tidak membuat laporan duplikat; status kembali PENDING agar admin
--     dapat meninjau ulang. Catatan admin sebelumnya tetap terbaca di
--     decision_reason.
-- ---------------------------------------------------------------------------
create or replace function public.customer_clarify_payment_report(
  p_report_id uuid,
  p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_report public.cash_payment_reports%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;
  if v_note is null then
    raise exception 'Klarifikasi wajib diisi';
  end if;
  if length(v_note) > 500 then
    raise exception 'Klarifikasi terlalu panjang';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil pelanggan tidak ditemukan';
  end if;
  if lower(coalesce(v_profile.role, '')) <> 'client' then
    raise exception 'Hanya akun pelanggan yang dapat melengkapi klarifikasi';
  end if;
  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun pelanggan tidak aktif';
  end if;

  select * into v_report from public.cash_payment_reports where id = p_report_id for update;
  if not found then
    raise exception 'Laporan tidak ditemukan';
  end if;
  if v_report.customer_id is distinct from v_uid then
    raise exception 'Hanya pemilik laporan yang dapat melengkapi klarifikasi';
  end if;
  if v_report.status <> 'NEEDS_CLARIFICATION' then
    raise exception 'Laporan tidak dalam status menunggu klarifikasi';
  end if;

  update public.cash_payment_reports
  set note = case
        when coalesce(note, '') = '' then v_note
        else note || E'\nKlarifikasi pelanggan: ' || v_note
      end,
      status = 'PENDING',
      reviewed_by = null,
      reviewed_at = null,
      updated_at = now()
  where id = p_report_id;

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
  values (
    v_uid, 'customer_clarify_payment_report', 'cash_payment_reports', p_report_id::text,
    'Pelanggan melengkapi klarifikasi laporan pembayaran',
    jsonb_build_object('order_id', v_report.order_id, 'note', v_note)
  );

  return jsonb_build_object('ok', true, 'report_id', p_report_id, 'status', 'PENDING');
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. RPC: ADMIN MEMERIKSA LAPORAN
--    APPROVE -> settlement satu kali; REJECT / CLARIFY -> tanpa settlement.
-- ---------------------------------------------------------------------------
create or replace function public.admin_review_payment_report(
  p_report_id uuid,
  p_decision text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_report public.cash_payment_reports%rowtype;
  v_order public.orders%rowtype;
  v_decision text := upper(coalesce(nullif(btrim(p_decision), ''), ''));
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_result jsonb;
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Hanya admin yang dapat memeriksa laporan pembayaran';
  end if;
  if v_decision not in ('APPROVE', 'REJECT', 'CLARIFY') then
    raise exception 'Keputusan tidak valid (APPROVE/REJECT/CLARIFY)';
  end if;
  if v_decision in ('REJECT', 'CLARIFY') and v_reason is null then
    raise exception 'Alasan wajib diisi untuk penolakan/permintaan klarifikasi';
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'Alasan terlalu panjang';
  end if;

  select * into v_profile from public.profiles where id = v_uid;

  select * into v_report from public.cash_payment_reports where id = p_report_id for update;
  if not found then
    raise exception 'Laporan tidak ditemukan';
  end if;

  select * into v_order from public.orders where id = v_report.order_id for update;
  if not found then
    raise exception 'Pesanan untuk laporan ini tidak ditemukan';
  end if;

  if v_decision = 'APPROVE' then
    if v_report.status = 'APPROVED' then
      return jsonb_build_object('ok', true, 'already_reviewed', true, 'status', 'APPROVED');
    end if;
    if v_report.status = 'REJECTED' then
      raise exception 'Laporan sudah ditolak sebelumnya';
    end if;

    v_result := public._settle_order_cash(
      v_report.order_id, v_uid,
      coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Admin'),
      'ADMIN_APPROVE'
    );

    update public.cash_payment_reports
    set status = 'APPROVED',
        reviewed_by = v_uid,
        reviewed_at = now(),
        decision_reason = v_reason,
        updated_at = now()
    where id = p_report_id;

    insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
    values (
      v_uid, 'admin_approve_payment_report', 'cash_payment_reports', p_report_id::text,
      'Admin menyetujui laporan pembayaran dan menyelesaikan transaksi',
      jsonb_build_object('order_id', v_report.order_id, 'settlement', v_result)
    );

    return jsonb_build_object(
      'ok', true,
      'status', 'APPROVED',
      'already_settled', coalesce((v_result ->> 'already_settled')::boolean, false)
    );
  end if;

  if v_report.status not in ('PENDING', 'NEEDS_CLARIFICATION') then
    raise exception 'Laporan sudah diproses sebelumnya (%)', v_report.status;
  end if;

  if v_decision = 'REJECT' then
    update public.cash_payment_reports
    set status = 'REJECTED',
        reviewed_by = v_uid,
        reviewed_at = now(),
        decision_reason = v_reason,
        updated_at = now()
    where id = p_report_id;

    insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
    values (
      v_uid, 'admin_reject_payment_report', 'cash_payment_reports', p_report_id::text,
      'Admin menolak laporan pembayaran',
      jsonb_build_object('order_id', v_report.order_id, 'reason', v_reason)
    );
  else
    update public.cash_payment_reports
    set status = 'NEEDS_CLARIFICATION',
        reviewed_by = v_uid,
        reviewed_at = now(),
        decision_reason = v_reason,
        updated_at = now()
    where id = p_report_id;

    insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
    values (
      v_uid, 'admin_request_payment_clarification', 'cash_payment_reports', p_report_id::text,
      'Admin meminta klarifikasi bukti pembayaran',
      jsonb_build_object('order_id', v_report.order_id, 'reason', v_reason)
    );
  end if;

  return jsonb_build_object('ok', true, 'status', case when v_decision = 'REJECT' then 'REJECTED' else 'NEEDS_CLARIFICATION' end);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. PELANGGAN TIDAK BOLEH MELAKUKAN SETTLEMENT LANGSUNG
--    customer_settle_order (M9) dicabut dari anon/authenticated.
--    Tukang dan admin memakai RPC di atas.
-- ---------------------------------------------------------------------------
revoke execute on function public.customer_settle_order(uuid) from anon;
revoke execute on function public.customer_settle_order(uuid) from authenticated;

-- ---------------------------------------------------------------------------
-- 9. HAK EKSEKUSI RPC BARU
-- ---------------------------------------------------------------------------
revoke all on function public.tukang_confirm_cash_payment(uuid) from public;
revoke all on function public.customer_report_cash_payment(uuid, text) from public;
revoke all on function public.customer_clarify_payment_report(uuid, text) from public;
revoke all on function public.admin_review_payment_report(uuid, text, text) from public;

revoke all on function public.tukang_confirm_cash_payment(uuid) from anon;
revoke all on function public.customer_report_cash_payment(uuid, text) from anon;
revoke all on function public.customer_clarify_payment_report(uuid, text) from anon;
revoke all on function public.admin_review_payment_report(uuid, text, text) from anon;

grant execute on function public.tukang_confirm_cash_payment(uuid) to authenticated, service_role;
grant execute on function public.customer_report_cash_payment(uuid, text) to authenticated, service_role;
grant execute on function public.customer_clarify_payment_report(uuid, text) to authenticated, service_role;
grant execute on function public.admin_review_payment_report(uuid, text, text) to authenticated, service_role;

commit;
