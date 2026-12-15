begin;

-- ===========================================================================
-- M14 - Transfer-only customer payments, verified escrow settlement,
--       tukang earnings balance, and ledger-backed withdrawals.
--
-- Accounting rules:
--   - Customer pays service_amount + Rp2.000 customer service fee by transfer
--     to the platform/admin account. Platform admin verifies before settlement.
--   - On verified settlement, tukang earns service_amount (EARNING ledger) and
--     the Rp2.000 deposit service fee is deducted once (SERVICE_FEE ledger).
--   - Customer service fee is platform revenue only for TRANSFER/PAID orders.
--     Historical CASH/PAID orders are preserved but their finance platform_fee
--     is NOT platform revenue because the customer paid the tukang directly.
--   - Withdrawals debit the earnings balance only when admin approves them,
--     and every balance change is written to wallet_transactions.
--
-- Historical CASH data is intentionally not rewritten or backfilled.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. Finance transactions: allow TRANSFER and store transfer verification data
-- ---------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.finance_transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%payment_method%'
  loop
    execute format('alter table public.finance_transactions drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.finance_transactions
  drop constraint if exists finance_transactions_payment_method_check;

alter table public.finance_transactions
  add constraint finance_transactions_payment_method_check
  check (payment_method in ('CASH', 'TRANSFER'));

alter table public.finance_transactions
  alter column payment_method set default 'TRANSFER';

alter table public.finance_transactions
  add column if not exists payment_reference text,
  add column if not exists payment_proof text,
  add column if not exists reported_at timestamptz,
  add column if not exists reviewed_by uuid references public.profiles (id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

-- ---------------------------------------------------------------------------
-- 2. Reuse cash_payment_reports as the single transport-payment report table
-- ---------------------------------------------------------------------------
-- Note: payment_method NULL for historical CASH reports; only TRANSFER gets default.
alter table public.cash_payment_reports
  add column if not exists payment_method text,
  add column if not exists payment_reference text,
  add column if not exists payment_proof text;

alter table public.cash_payment_reports
  drop constraint if exists cash_payment_reports_payment_method_check;

alter table public.cash_payment_reports
  add constraint cash_payment_reports_payment_method_check
  check (payment_method in ('CASH', 'TRANSFER'));

-- ---------------------------------------------------------------------------
-- 3. Tukang wallets: separate deposit balance and earnings balance
-- ---------------------------------------------------------------------------
alter table public.tukang_wallets
  add column if not exists earnings_balance integer not null default 0;

alter table public.tukang_wallets
  drop constraint if exists tukang_wallets_earnings_balance_check;

alter table public.tukang_wallets
  add constraint tukang_wallets_earnings_balance_check
  check (earnings_balance >= 0);

-- ---------------------------------------------------------------------------
-- 4. Ledger: add EARNING / WITHDRAWAL and identify which balance moved
-- ---------------------------------------------------------------------------
alter table public.wallet_transactions
  add column if not exists balance_kind text not null default 'DEPOSIT';

alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_balance_kind_check;

alter table public.wallet_transactions
  add constraint wallet_transactions_balance_kind_check
  check (balance_kind in ('DEPOSIT', 'EARNINGS'));

do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.wallet_transactions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%transaction_type%'
  loop
    execute format('alter table public.wallet_transactions drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.wallet_transactions
  add constraint wallet_transactions_transaction_type_check
  check (transaction_type in ('DEPOSIT', 'SERVICE_FEE', 'ADJUSTMENT', 'REFUND', 'EARNING', 'WITHDRAWAL'));

-- ---------------------------------------------------------------------------
-- 5. Withdrawals: review metadata and wallet linkage; writes only via RPC
-- ---------------------------------------------------------------------------
alter table public.withdrawals
  add column if not exists wallet_id uuid references public.tukang_wallets (id),
  add column if not exists reviewed_by uuid references public.profiles (id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists rejection_reason text;

drop policy if exists "withdrawals_insert" on public.withdrawals;
drop policy if exists "withdrawals_update_admin" on public.withdrawals;
drop policy if exists "withdrawals_delete_admin" on public.withdrawals;
revoke insert, update, delete on table public.withdrawals from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Handover creates a TRANSFER bill awaiting admin verification
-- ---------------------------------------------------------------------------
create or replace function public.tukang_submit_handover(p_order_id uuid, p_service_amount integer default null)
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
  v_amount integer;
  v_history jsonb;
begin
  if v_uid is null then raise exception 'Sesi login tidak ditemukan'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then raise exception 'Profil tukang tidak ditemukan'; end if;
  if lower(coalesce(v_profile.role, '')) <> 'tukang' then raise exception 'Hanya tukang yang dapat mengajukan serah terima'; end if;
  if v_profile.approval_status <> 'approved' then raise exception 'Akun tukang belum disetujui admin'; end if;
  if coalesce(v_profile.is_active, true) is not true then raise exception 'Akun tukang tidak aktif'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pesanan tidak ditemukan'; end if;
  if v_order.tukang_id is distinct from v_uid then raise exception 'Pesanan ini bukan milik Anda'; end if;

  select * into v_finance from public.finance_transactions where order_id = p_order_id;
  if found then
    return jsonb_build_object('ok', true, 'already_submitted', true, 'total_amount', v_finance.total_amount);
  end if;

  if v_order.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
    raise exception 'Status pesanan tidak memungkinkan pengajuan serah terima';
  end if;

  if p_service_amount is null or p_service_amount <= 0 or p_service_amount > 1000000000 then
    raise exception 'Masukkan harga jasa final yang valid dan telah disepakati dengan pelanggan';
  end if;

  -- Wajib status DISEPAKATI sebelum tukang dapat mengajukan serah terima
  if coalesce(v_order.price_status, 'BELUM_DIAJUKAN') <> 'DISEPAKATI' then
    raise exception 'Pesanan harus memiliki harga jasa final (DISEPAKATI) sebelum serah terima diajukan';
  end if;

  -- agreed_service_amount wajib terdefinisi dan positif. Perbandingan dengan
  -- NULL (v_amount != NULL) selalu bernilai NULL dan tidak akan memunculkan
  -- exception, jadi NULL harus ditangani secara eksplisit di atas.
  if v_order.agreed_service_amount is null then
    raise exception 'Harga jasa yang disepakati pada pesanan ini belum tersedia';
  end if;
  if v_order.agreed_service_amount <= 0 then
    raise exception 'Harga jasa yang disepakati pada pesanan ini tidak valid';
  end if;

  v_amount := p_service_amount;

  -- Nominal final harus persis sama dengan agreed_service_amount (keduanya sudah
  -- dipastikan tidak NULL di atas, jadi perbandingan sekarang aman).
  if v_amount <> v_order.agreed_service_amount then
    raise exception 'Nominal harus persis sama dengan harga jasa yang telah disepakati (Rp %).', v_order.agreed_service_amount;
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

  v_history := coalesce(v_order.price_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'type', 'FINAL_PRICE',
    'amount', v_amount,
    'by', v_uid,
    'byName', coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Tukang'),
    'at', now(),
    'note', 'Harga jasa final dicatat tukang setelah pekerjaan selesai (proposal 2.3.4)'
  ));

  -- Kompatibilitas M12 (protect_order_changes): jalur serah terima diizinkan oleh
  -- trigger tanpa konteks _order_price_rpc_context. Kondisi carve-out handover
  -- terpenuhi di sini:
  --   - old.status in ('DITERIMA', 'DALAM_PENGERJAAN')  -> divalidasi di atas
  --   - new.status = 'MENUNGGU_SERAH_TERIMA'            -> di bawah
  --   - old.tukang_id = auth.uid()                       -> kepemilikan divalidasi di atas
  --   - handover.submittedBy = auth.uid()                -> disetel di bawah
  --   - price_history berisi entri tipe 'FINAL_PRICE'    -> disisipkan di atas
  -- Hanya kolom status, handover, price_history, updated_at yang diubah,
  -- sama persis dengan daftar kolom yang diizinkan trigger untuk jalur ini.
  --
  -- Konteks RPC negosiasi harga (_order_price_rpc_context, aksi PROPOSE/APPROVE/
  -- REJECT) TIDAK digunakan untuk serah terima: harga final ditulis tukang melalui
  -- jalur serah terima, bukan RPC negosiasi in-app. Menambahkan entri konteks
  -- dengan aksi 'HANDOVER' akan melanggar check constraint aksi pada
  -- _order_price_rpc_context dan berarti mengubah aturan perlindungan harga M12,
  -- yang dilarang. enforce_order_price_agreement (M11) juga melewati update ini
  -- karena price_history sudah berisi entri FINAL_PRICE.

  update public.orders
  set status = 'MENUNGGU_SERAH_TERIMA',
      price_history = v_history,
      handover = jsonb_build_object(
        'submittedAt', now(),
        'submittedBy', v_uid,
        'submittedByName', coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Tukang')
      ),
      updated_at = now()
  where id = p_order_id;

  -- Customer pays by transfer to the platform. Admin verifies the transfer
  -- before the order can settle.
  insert into public.finance_transactions (
    order_id, tukang_id, customer_id, service_amount, platform_fee, total_amount,
    payment_method, payment_status
  )
  values (
    p_order_id, v_uid, v_order.customer_id, v_amount, 2000, v_amount + 2000,
    'TRANSFER', 'PENDING'
  );

  return jsonb_build_object('ok', true, 'already_submitted', false, 'total_amount', v_amount + 2000, 'service_amount', v_amount);
end;
$$;

revoke all on function public.tukang_submit_handover(uuid, integer) from public;
revoke all on function public.tukang_submit_handover(uuid, integer) from anon;
grant execute on function public.tukang_submit_handover(uuid, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Internal transfer settlement engine
-- ---------------------------------------------------------------------------
create or replace function public._settle_order_transfer(
  p_order_id uuid,
  p_actor_id uuid,
  p_actor_name text,
  p_report_id uuid default null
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
  v_earning_exists boolean := false;
begin
  if p_actor_id is null then raise exception 'Aktor penyelesaian tidak valid'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pesanan tidak ditemukan'; end if;

  select * into v_finance from public.finance_transactions where order_id = p_order_id for update;
  if not found then raise exception 'Tagihan belum dibuat oleh tukang'; end if;

  if v_finance.payment_status = 'PAID' and v_order.status = 'SELESAI' then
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
      balance_kind, reference_id, description, created_by
    )
    values (
      v_wallet.id, v_finance.tukang_id, 'SERVICE_FEE', -v_fee, v_wallet.balance, v_wallet.balance - v_fee,
      'DEPOSIT', p_order_id::text, 'Biaya layanan aplikasi untuk pesanan ' || p_order_id::text, p_actor_id
    );

    update public.tukang_wallets
    set balance = balance - v_fee, updated_at = v_now
    where id = v_wallet.id;

    v_wallet.balance := v_wallet.balance - v_fee;
  end if;

  select exists (
    select 1 from public.wallet_transactions
    where transaction_type = 'EARNING' and reference_id = p_order_id::text
  ) into v_earning_exists;

  if not v_earning_exists and v_finance.service_amount > 0 then
    insert into public.wallet_transactions (
      wallet_id, tukang_id, transaction_type, amount, balance_before, balance_after,
      balance_kind, reference_id, description, created_by
    )
    values (
      v_wallet.id, v_finance.tukang_id, 'EARNING', v_finance.service_amount,
      v_wallet.earnings_balance, v_wallet.earnings_balance + v_finance.service_amount,
      'EARNINGS', p_order_id::text,
      'Pendapatan jasa pesanan ' || p_order_id::text || ' setelah pembayaran transfer terverifikasi',
      p_actor_id
    );

    update public.tukang_wallets
    set earnings_balance = earnings_balance + v_finance.service_amount, updated_at = v_now
    where id = v_wallet.id;

    v_wallet.earnings_balance := v_wallet.earnings_balance + v_finance.service_amount;
  end if;

  update public.finance_transactions
  set payment_status = 'PAID',
      payment_method = 'TRANSFER',
      cash_confirmed_at = null,
      paid_at = v_now,
      reviewed_by = p_actor_id,
      reviewed_at = v_now,
      rejection_reason = null,
      updated_at = v_now
  where id = v_finance.id;

  update public.orders
  set status = 'SELESAI',
      handover = coalesce(handover, '{}'::jsonb) || jsonb_build_object(
        'paymentConfirmedAt', v_now,
        'paymentConfirmedBy', p_actor_id,
        'paymentConfirmedByName', coalesce(nullif(p_actor_name, ''), 'Admin'),
        'settlementSource', 'ADMIN_TRANSFER'
      ),
      updated_at = v_now
  where id = p_order_id;

  return jsonb_build_object(
    'ok', true,
    'already_settled', false,
    'platform_fee', v_fee,
    'service_amount', v_finance.service_amount,
    'total_amount', v_finance.total_amount,
    'earnings_balance_after', v_wallet.earnings_balance,
    'deposit_balance_after', v_wallet.balance,
    'report_id', p_report_id
  );
end;
$$;

revoke all on function public._settle_order_transfer(uuid, uuid, text, uuid) from public;
revoke all on function public._settle_order_transfer(uuid, uuid, text, uuid) from anon;
revoke all on function public._settle_order_transfer(uuid, uuid, text, uuid) from authenticated;

-- ---------------------------------------------------------------------------
-- 8. Customer reports a transfer payment (does not settle)
-- ---------------------------------------------------------------------------
create or replace function public.customer_report_transfer_payment(
  p_order_id uuid,
  p_reference text default null,
  p_proof text default null,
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
  v_reference text := nullif(btrim(coalesce(p_reference, '')), '');
  v_proof text := nullif(btrim(coalesce(p_proof, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_report_id uuid;
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;
  if v_reference is null and v_proof is null then
    raise exception 'Isi referensi atau bukti transfer terlebih dahulu';
  end if;
  if v_reference is not null and length(v_reference) > 500 then
    raise exception 'Referensi transfer terlalu panjang';
  end if;
  if v_proof is not null and length(v_proof) > 500 then
    raise exception 'Bukti transfer terlalu panjang';
  end if;
  if v_note is not null and length(v_note) > 500 then
    raise exception 'Catatan laporan terlalu panjang';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then raise exception 'Profil pelanggan tidak ditemukan'; end if;
  if lower(coalesce(v_profile.role, '')) <> 'client' then
    raise exception 'Hanya akun pelanggan yang dapat melaporkan pembayaran';
  end if;
  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun pelanggan tidak aktif';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pesanan tidak ditemukan'; end if;
  if v_order.customer_id is distinct from v_uid then
    raise exception 'Hanya pemilik pesanan yang dapat melaporkan pembayaran';
  end if;

  if v_order.status = 'SELESAI' then
    return jsonb_build_object('ok', true, 'already_settled', true);
  end if;
  if v_order.status <> 'MENUNGGU_SERAH_TERIMA' then
    raise exception 'Laporan hanya dapat dibuat setelah tukang mengajukan serah terima';
  end if;

  select * into v_finance from public.finance_transactions where order_id = p_order_id for update;
  if not found then raise exception 'Tagihan belum dibuat oleh tukang'; end if;
  if v_finance.payment_status = 'PAID' then
    return jsonb_build_object('ok', true, 'already_settled', true);
  end if;

  -- Izinkan laporan baru setelah laporan sebelumnya REJECTED atau APPROVED;
  -- cegah hanya dua laporan aktif (PENDING/NEEDS_CLARIFICATION) per pesanan.
  -- Riwayat laporan lama tidak dihapus dan tidak di-backfill.
  -- Pengecekan di bawah memberikan pesan error yang akurat dalam alur biasa.
  -- Unique partial index cash_payment_reports_one_open_idx (M13) adalah
  -- backstop konkurensi untuk permintaan bersamaan; unique_violation
  -- ditangani sebagai backstop agar error bersih, bukan ecpg exception kasar.
  if exists (
    select 1 from public.cash_payment_reports
    where order_id = p_order_id
      and status in ('PENDING', 'NEEDS_CLARIFICATION')
  ) then
    raise exception 'Laporan sebelumnya untuk pesanan ini masih diproses admin';
  end if;

  begin
    insert into public.cash_payment_reports (
      order_id, customer_id, tukang_id, amount, note,
      payment_method, payment_reference, payment_proof
    )
    values (
      p_order_id, v_uid, v_order.tukang_id, v_finance.total_amount, v_note,
      'TRANSFER', v_reference, v_proof
    )
    returning id into v_report_id;
  exception when unique_violation then
    raise exception 'Laporan sebelumnya untuk pesanan ini masih diproses admin';
  end;

  update public.finance_transactions
  set payment_method = 'TRANSFER',
      payment_reference = coalesce(v_reference, payment_reference),
      payment_proof = coalesce(v_proof, payment_proof),
      reported_at = now(),
      rejection_reason = null,
      updated_at = now()
  where id = v_finance.id;

  -- Catatan aktivitas pelanggan tidak dimasukkan ke admin_activity_logs,
  -- karena tindakan ini dilakukan oleh pelanggan, bukan admin.
  -- Informasi laporan disimpan dalam cash_payment_reports dan finance_transactions.

  return jsonb_build_object('ok', true, 'report_id', v_report_id, 'status', 'PENDING');
end;
$$;

revoke all on function public.customer_report_transfer_payment(uuid, text, text, text) from public;
revoke all on function public.customer_report_transfer_payment(uuid, text, text, text) from anon;
grant execute on function public.customer_report_transfer_payment(uuid, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9. Admin verifies transfer report -> settlement once
-- ---------------------------------------------------------------------------
create or replace function public.admin_review_transfer_payment(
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
  if not found then raise exception 'Laporan tidak ditemukan'; end if;
  if v_report.payment_method <> 'TRANSFER' then
    raise exception 'Hanya laporan pembayaran transfer yang dapat diproses';
  end if;

  select * into v_order from public.orders where id = v_report.order_id for update;
  if not found then raise exception 'Pesanan untuk laporan ini tidak ditemukan'; end if;

  if v_decision = 'APPROVE' then
    if v_report.status = 'APPROVED' then
      return jsonb_build_object('ok', true, 'already_reviewed', true, 'status', 'APPROVED');
    end if;
    if v_report.status = 'REJECTED' then
      raise exception 'Laporan sudah ditolak sebelumnya';
    end if;
    -- APPLY hanya boleh untuk laporan PENDING atau NEEDS_CLARIFICATION.
    -- Status lain (termasuk nilai tak terduga) ditolak secara eksplisit sebelum
    -- settlement dieksekusi.
    if v_report.status not in ('PENDING', 'NEEDS_CLARIFICATION') then
      raise exception 'Laporan tidak dapat disetujui dengan status (%)', v_report.status;
    end if;

    -- Pemeriksaan status di atas dilakukan pada baris report yang sudah dikunci
    -- (SELECT ... FOR UPDATE). _settle_order_transfer mengunci order dan
    -- finance_transactions, lalu mengembalikan already_settled bila pembayaran
    -- sudah PAID. Ledger SERVICE_FEE/EARNING ditulis hanya jika referensi order
    -- belum ada (unik per order), jadi dua permintaan admin bersamaan tidak
    -- menghasilkan settlement atau ledger ganda.
    v_result := public._settle_order_transfer(
      v_report.order_id, v_uid,
      coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Admin'),
      p_report_id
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
      v_uid, 'admin_approve_transfer_payment', 'cash_payment_reports', p_report_id::text,
      'Admin memverifikasi transfer dan menyelesaikan transaksi',
      jsonb_build_object('order_id', v_report.order_id, 'settlement', v_result)
    );

    return jsonb_build_object(
      'ok', true,
      'status', 'APPROVED',
      'already_settled', coalesce((v_result ->> 'already_settled')::boolean, false),
      'earnings_balance_after', v_result -> 'earnings_balance_after'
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

    update public.finance_transactions
    set rejection_reason = v_reason,
        updated_at = now()
    where order_id = v_report.order_id and payment_status <> 'PAID';

    insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
    values (
      v_uid, 'admin_reject_transfer_payment', 'cash_payment_reports', p_report_id::text,
      'Admin menolak laporan pembayaran transfer',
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
      v_uid, 'admin_request_transfer_clarification', 'cash_payment_reports', p_report_id::text,
      'Admin meminta klarifikasi bukti transfer',
      jsonb_build_object('order_id', v_report.order_id, 'reason', v_reason)
    );
  end if;

  return jsonb_build_object('ok', true, 'status', case when v_decision = 'REJECT' then 'REJECTED' else 'NEEDS_CLARIFICATION' end);
end;
$$;

revoke all on function public.admin_review_transfer_payment(uuid, text, text) from public;
revoke all on function public.admin_review_transfer_payment(uuid, text, text) from anon;
grant execute on function public.admin_review_transfer_payment(uuid, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 10. Retire cash settlement/report RPCs. Keep the generic clarification RPC
--     (it never settles money) for transfer reports.
-- ---------------------------------------------------------------------------
drop function if exists public.admin_review_payment_report(uuid, text, text);
drop function if exists public.customer_report_cash_payment(uuid, text);
drop function if exists public.tukang_confirm_cash_payment(uuid);
drop function if exists public._settle_order_cash(uuid, uuid, text, text);

-- ---------------------------------------------------------------------------
-- 11. Tukang withdrawal request: server-side balance check
-- ---------------------------------------------------------------------------
create or replace function public.tukang_request_withdrawal(
  p_amount integer,
  p_account text,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_wallet public.tukang_wallets%rowtype;
  v_account text := nullif(btrim(coalesce(p_account, '')), '');
  v_key text;
  v_existing public.withdrawals%rowtype;
  v_held integer := 0;
  v_available integer := 0;
  v_id text;
  v_withdrawal public.withdrawals%rowtype;
begin
  if v_uid is null then raise exception 'Sesi login tidak ditemukan'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then raise exception 'Profil tukang tidak ditemukan'; end if;
  if lower(coalesce(v_profile.role, '')) <> 'tukang' then
    raise exception 'Hanya tukang yang dapat mengajukan penarikan';
  end if;
  if v_profile.approval_status <> 'approved' then
    raise exception 'Akun tukang belum disetujui admin';
  end if;
  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun tukang tidak aktif';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal penarikan harus bilangan bulat positif';
  end if;
  if v_account is null then
    raise exception 'Rekening tujuan wajib diisi';
  end if;
  if length(v_account) > 300 then
    raise exception 'Data rekening tujuan terlalu panjang';
  end if;

  v_key := v_uid::text || ':' || coalesce(nullif(btrim(coalesce(p_idempotency_key, '')), ''), gen_random_uuid()::text);

  select * into v_existing from public.withdrawals
  where tukang_id = v_uid and idempotency_key = v_key
  order by created_at desc
  limit 1;
  if found then
    return jsonb_build_object(
      'ok', true, 'idempotent', true,
      'withdrawal_id', v_existing.id, 'id', v_existing.id,
      'tukang_id', v_existing.tukang_id,
      'status', v_existing.status, 'amount', v_existing.amount, 'account', v_existing.account,
      'created_at', v_existing.created_at
    );
  end if;

  insert into public.tukang_wallets (tukang_id, balance)
  values (v_uid, 0)
  on conflict (tukang_id) do nothing;

  select * into v_wallet from public.tukang_wallets where tukang_id = v_uid for update;

  -- Cek penarikan MENUNGGU setelah wallet terkunci untuk mencegah race condition
  if exists (
    select 1 from public.withdrawals where tukang_id = v_uid and status = 'MENUNGGU'
  ) then
    raise exception 'Masih ada penarikan MENUNGGU. Tunggu proses sebelumnya selesai.';
  end if;

  select coalesce(sum(amount), 0) into v_held
  from public.withdrawals
  where tukang_id = v_uid and status = 'MENUNGGU';

  v_available := greatest(0, v_wallet.earnings_balance - v_held);
  if p_amount > v_available then
    raise exception 'Nominal melebihi saldo pendapatan tersedia (Rp %)', v_available;
  end if;

  v_id := 'WD-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));

  insert into public.withdrawals (
    id, tukang_id, amount, account, status, idempotency_key, wallet_id
  )
  values (v_id, v_uid, p_amount, v_account, 'MENUNGGU', v_key, v_wallet.id)
  returning * into v_withdrawal;

  -- Catatan penarikan oleh tukang tidak ditulis ke admin_activity_logs:
  -- admin_id merujuk ke profil admin, bukan tukang, dan tidak ada tabel
  -- aktivitas pengguna terpisah di basis data. Riwayat penarikan tersimpan di
  -- withdrawals dan wallet_transactions (tipe WITHDRAWAL) setelah disetujui admin.

  return jsonb_build_object(
    'ok', true, 'idempotent', false,
    'withdrawal_id', v_withdrawal.id, 'id', v_withdrawal.id,
    'tukang_id', v_withdrawal.tukang_id,
    'status', v_withdrawal.status, 'amount', v_withdrawal.amount, 'account', v_withdrawal.account,
    'created_at', v_withdrawal.created_at
  );
end;
$$;

revoke all on function public.tukang_request_withdrawal(integer, text, text) from public;
revoke all on function public.tukang_request_withdrawal(integer, text, text) from anon;
grant execute on function public.tukang_request_withdrawal(integer, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 12. Admin approves/rejects withdrawal with ledger deduction on approval
-- ---------------------------------------------------------------------------
create or replace function public.admin_review_withdrawal(
  p_withdrawal_id text,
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
  v_withdrawal public.withdrawals%rowtype;
  v_wallet public.tukang_wallets%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_ledger_exists boolean := false;
  v_now timestamptz := now();
begin
  if v_uid is null or not public.is_admin() then
    raise exception 'Hanya admin yang dapat memproses penarikan';
  end if;
  if p_reason is not null and length(p_reason) > 500 then
    raise exception 'Alasan terlalu panjang';
  end if;

  select * into v_withdrawal from public.withdrawals where id = p_withdrawal_id for update;
  if not found then raise exception 'Pengajuan penarikan tidak ditemukan'; end if;

  if v_withdrawal.status = 'DISETUJUI' and p_approve then
    return jsonb_build_object('ok', true, 'already_reviewed', true, 'status', 'DISETUJUI');
  end if;
  if v_withdrawal.status = 'DITOLAK' and not p_approve then
    return jsonb_build_object('ok', true, 'already_reviewed', true, 'status', 'DITOLAK');
  end if;
  if v_withdrawal.status <> 'MENUNGGU' then
    raise exception 'Penarikan sudah diproses sebelumnya (%)', v_withdrawal.status;
  end if;

  if not p_approve then
    if v_reason is null then
      raise exception 'Alasan penolakan wajib diisi';
    end if;

    update public.withdrawals
    set status = 'DITOLAK',
        reviewed_by = v_uid,
        reviewed_at = v_now,
        rejection_reason = v_reason,
        updated_at = v_now
    where id = p_withdrawal_id;

    insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
    values (
      v_uid, 'admin_reject_withdrawal', 'withdrawals', p_withdrawal_id,
      'Admin menolak pengajuan penarikan',
      jsonb_build_object('amount', v_withdrawal.amount, 'reason', v_reason)
    );

    return jsonb_build_object('ok', true, 'status', 'DITOLAK');
  end if;

  insert into public.tukang_wallets (tukang_id, balance)
  values (v_withdrawal.tukang_id, 0)
  on conflict (tukang_id) do nothing;

  select * into v_wallet from public.tukang_wallets where tukang_id = v_withdrawal.tukang_id for update;

  if v_wallet.earnings_balance < v_withdrawal.amount then
    raise exception 'Saldo pendapatan tukang tidak mencukupi untuk penarikan ini';
  end if;

  select exists (
    select 1 from public.wallet_transactions
    where transaction_type = 'WITHDRAWAL' and reference_id = v_withdrawal.id
  ) into v_ledger_exists;

  if not v_ledger_exists then
    insert into public.wallet_transactions (
      wallet_id, tukang_id, transaction_type, amount, balance_before, balance_after,
      balance_kind, reference_id, description, created_by
    )
    values (
      v_wallet.id, v_withdrawal.tukang_id, 'WITHDRAWAL', -v_withdrawal.amount,
      v_wallet.earnings_balance, v_wallet.earnings_balance - v_withdrawal.amount,
      'EARNINGS', v_withdrawal.id,
      'Penarikan saldo pendapatan ke ' || v_withdrawal.account, v_uid
    );

    update public.tukang_wallets
    set earnings_balance = earnings_balance - v_withdrawal.amount, updated_at = v_now
    where id = v_wallet.id;
  end if;

  update public.withdrawals
  set status = 'DISETUJUI',
      reviewed_by = v_uid,
      reviewed_at = v_now,
      rejection_reason = null,
      updated_at = v_now
  where id = p_withdrawal_id;

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
  values (
    v_uid, 'admin_approve_withdrawal', 'withdrawals', p_withdrawal_id,
    'Admin menyetujui pengajuan penarikan dan mencatat mutasi ledger',
    jsonb_build_object('amount', v_withdrawal.amount, 'earnings_balance_after', v_wallet.earnings_balance - v_withdrawal.amount)
  );

  return jsonb_build_object(
    'ok', true, 'status', 'DISETUJUI',
    'earnings_balance_after', v_wallet.earnings_balance - v_withdrawal.amount
  );
end;
$$;

revoke all on function public.admin_review_withdrawal(text, boolean, text) from public;
revoke all on function public.admin_review_withdrawal(text, boolean, text) from anon;
grant execute on function public.admin_review_withdrawal(text, boolean, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 13. Helpful indexes
-- ---------------------------------------------------------------------------
create index if not exists finance_transactions_method_status_idx
  on public.finance_transactions (payment_method, payment_status, paid_at desc);
create index if not exists withdrawals_status_idx
  on public.withdrawals (tukang_id, status, created_at desc);
create index if not exists wallet_transactions_kind_idx
  on public.wallet_transactions (balance_kind, transaction_type, created_at desc);

-- ---------------------------------------------------------------------------
-- 14. Perbaikan validasi status pengajuan harga tukang
--     Izinkan pengajuan harga pada pesanan berstatus DITERIMA atau
--     DALAM_PENGERJAAN (saat pekerjaan sudah berjalan dan selesai).
--     Tidak mengubah status pesanan menjadi DITERIMA hanya untuk melewati
--     validasi. Harga tetap harus DISEPAKATI sebelum serah terima diajukan.
-- ---------------------------------------------------------------------------
create or replace function public.tukang_propose_price(
  p_order_id uuid,
  p_service_amount integer,
  p_breakdown jsonb default '[]'::jsonb,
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
  v_now timestamptz := now();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_breakdown jsonb := coalesce(p_breakdown, '[]'::jsonb);
  v_history jsonb;
  v_has_finance boolean := false;
begin
  if v_uid is null then raise exception 'Sesi login tidak ditemukan'; end if;
  if p_service_amount is null or p_service_amount <= 0 or p_service_amount > 1000000000 then
    raise exception 'Nominal harga jasa tidak valid';
  end if;
  if v_note is not null and length(v_note) > 500 then raise exception 'Catatan harga terlalu panjang'; end if;
  if jsonb_typeof(v_breakdown) <> 'array' then raise exception 'Rincian biaya tidak valid'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then raise exception 'Profil tukang tidak ditemukan'; end if;
  if lower(coalesce(v_profile.role, '')) <> 'tukang' then raise exception 'Hanya tukang yang dapat mengajukan harga'; end if;
  if v_profile.approval_status <> 'approved' then raise exception 'Akun tukang belum disetujui admin'; end if;
  if coalesce(v_profile.is_active, true) is not true then raise exception 'Akun tukang tidak aktif'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pesanan tidak ditemukan'; end if;
  if v_order.tukang_id is distinct from v_uid then raise exception 'Pesanan ini bukan milik Anda'; end if;
  -- Izinkan pengajuan harga pada pesanan DITERIMA atau DALAM_PENGERJAAN.
  -- Jangan mengubah status pesanan menjadi DITERIMA hanya untuk melewati validasi.
  if v_order.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
    raise exception 'Harga hanya dapat diajukan pada pesanan berstatus DITERIMA atau DALAM_PENGERJAAN';
  end if;
  if coalesce(v_order.price_status, 'BELUM_DIAJUKAN') = 'DISEPAKATI' then
    raise exception 'Harga yang sudah disepakati tidak dapat diubah';
  end if;
  select exists(select 1 from public.finance_transactions ft where ft.order_id = p_order_id) into v_has_finance;
  if v_has_finance or v_order.handover is not null then
    raise exception 'Harga tidak dapat diubah karena proses serah terima/tagihan sudah berjalan';
  end if;

  v_history := coalesce(v_order.price_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'type', 'PROPOSED',
    'amount', p_service_amount,
    'breakdown', v_breakdown,
    'note', v_note,
    'by', v_uid,
    'byName', coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Tukang'),
    'at', v_now
  ));

  insert into public._order_price_rpc_context (backend_pid, order_id, action)
  values (pg_backend_pid(), p_order_id, 'PROPOSE')
  on conflict (backend_pid) do update
  set order_id = excluded.order_id,
      action = excluded.action,
      created_at = now();

  update public.orders
  set price_status = 'DIAJUKAN',
      proposed_service_amount = p_service_amount,
      proposed_breakdown = v_breakdown,
      proposed_at = v_now,
      proposed_by = v_uid,
      proposed_note = v_note,
      price_rejected_reason = null,
      price_history = v_history,
      updated_at = v_now
  where id = p_order_id;

  delete from public._order_price_rpc_context where backend_pid = pg_backend_pid();

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'DIAJUKAN', 'amount', p_service_amount);
end;
$$;

revoke all on function public.tukang_propose_price(uuid, integer, jsonb, text) from public;
revoke all on function public.tukang_propose_price(uuid, integer, jsonb, text) from anon;
grant execute on function public.tukang_propose_price(uuid, integer, jsonb, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 15. Perbaikan trigger protect_order_changes: izinkan aksi PROPOSE pada
--     pesanan berstatus DITERIMA atau DALAM_PENGERJAAN.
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
      -- Izinkan PROPOSE pada pesanan DITERIMA atau DALAM_PENGERJAAN.
      if old.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
        raise exception 'Harga hanya dapat diajukan pada pesanan berstatus DITERIMA atau DALAM_PENGERJAAN';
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
      -- Izinkan APPROVE pada pesanan DITERIMA atau DALAM_PENGERJAAN.
      if old.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
        raise exception 'Harga hanya dapat disetujui saat pesanan berstatus DITERIMA atau DALAM_PENGERJAAN';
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
      -- Izinkan REJECT pada pesanan DITERIMA atau DALAM_PENGERJAAN.
      if old.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
        raise exception 'Harga hanya dapat ditolak saat pesanan berstatus DITERIMA atau DALAM_PENGERJAAN';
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
-- 16. Perbaikan validasi persetujuan harga client
--     Izinkan Client menyetujui atau menolak harga pada pesanan berstatus
--     DITERIMA atau DALAM_PENGERJAAN. Tidak mengubah status pekerjaan dari
--     DALAM_PENGERJAAN menjadi DITERIMA.
-- ---------------------------------------------------------------------------
create or replace function public.client_approve_price(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_order public.orders%rowtype;
  v_now timestamptz := now();
  v_history jsonb;
  v_has_finance boolean := false;
begin
  if v_uid is null then raise exception 'Sesi login tidak ditemukan'; end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found then raise exception 'Profil pelanggan tidak ditemukan'; end if;
  if lower(coalesce(v_profile.role, '')) <> 'client' then raise exception 'Hanya akun pelanggan yang dapat menyetujui harga'; end if;
  if coalesce(v_profile.is_active, true) is not true then raise exception 'Akun pelanggan tidak aktif'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pesanan tidak ditemukan'; end if;
  if v_order.customer_id is distinct from v_uid then
    raise exception 'Hanya pemilik pesanan yang dapat menyetujui harga';
  end if;
  -- Izinkan APPROVE pada pesanan DITERIMA atau DALAM_PENGERJAAN.
  if v_order.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
    raise exception 'Harga hanya dapat disetujui saat pesanan berstatus DITERIMA atau DALAM_PENGERJAAN';
  end if;
  if coalesce(v_order.price_status, 'BELUM_DIAJUKAN') = 'DISEPAKATI' then
    return jsonb_build_object('ok', true, 'already_agreed', true, 'amount', v_order.agreed_service_amount);
  end if;
  if coalesce(v_order.price_status, '') <> 'DIAJUKAN' then
    raise exception 'Belum ada pengajuan harga yang dapat disetujui';
  end if;
  if v_order.proposed_service_amount is null or v_order.proposed_service_amount <= 0 or v_order.proposed_service_amount > 1000000000 then
    raise exception 'Nominal pengajuan harga tidak valid';
  end if;
  if jsonb_typeof(coalesce(v_order.proposed_breakdown, '[]'::jsonb)) <> 'array' then
    raise exception 'Rincian pengajuan harga tidak valid';
  end if;
  select exists(select 1 from public.finance_transactions ft where ft.order_id = p_order_id) into v_has_finance;
  if v_has_finance or v_order.handover is not null then
    raise exception 'Harga tidak dapat disetujui karena proses serah terima/tagihan sudah berjalan';
  end if;

  v_history := coalesce(v_order.price_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'type', 'APPROVED',
    'amount', v_order.proposed_service_amount,
    'breakdown', coalesce(v_order.proposed_breakdown, '[]'::jsonb),
    'by', v_uid,
    'byName', coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Pelanggan'),
    'at', v_now
  ));

  insert into public._order_price_rpc_context (backend_pid, order_id, action)
  values (pg_backend_pid(), p_order_id, 'APPROVE')
  on conflict (backend_pid) do update
  set order_id = excluded.order_id,
      action = excluded.action,
      created_at = now();

  update public.orders
  set price_status = 'DISEPAKATI',
      agreed_service_amount = v_order.proposed_service_amount,
      agreed_breakdown = coalesce(v_order.proposed_breakdown, '[]'::jsonb),
      agreed_at = v_now,
      agreed_by = v_uid,
      price_rejected_reason = null,
      price_history = v_history,
      total_cost = v_order.proposed_service_amount,
      cost_breakdown = coalesce(v_order.proposed_breakdown, '[]'::jsonb),
      updated_at = v_now
  where id = p_order_id;

  delete from public._order_price_rpc_context where backend_pid = pg_backend_pid();

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'DISEPAKATI', 'amount', v_order.proposed_service_amount);
end;
$$;

revoke all on function public.client_approve_price(uuid) from public;
revoke all on function public.client_approve_price(uuid) from anon;
grant execute on function public.client_approve_price(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 17. Perbaikan validasi penolakan harga client
--     Izinkan Client menolak harga pada pesanan berstatus DITERIMA atau
--     DALAM_PENGERJAAN.
-- ---------------------------------------------------------------------------
create or replace function public.client_reject_price(
  p_order_id uuid,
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
  v_order public.orders%rowtype;
  v_now timestamptz := now();
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_history jsonb;
  v_has_finance boolean := false;
begin
  if v_uid is null then raise exception 'Sesi login tidak ditemukan'; end if;
  if v_reason is not null and length(v_reason) > 500 then raise exception 'Alasan penolakan terlalu panjang'; end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found then raise exception 'Profil pelanggan tidak ditemukan'; end if;
  if lower(coalesce(v_profile.role, '')) <> 'client' then raise exception 'Hanya akun pelanggan yang dapat menolak harga'; end if;
  if coalesce(v_profile.is_active, true) is not true then raise exception 'Akun pelanggan tidak aktif'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pesanan tidak ditemukan'; end if;
  if v_order.customer_id is distinct from v_uid then
    raise exception 'Hanya pemilik pesanan yang dapat menolak harga';
  end if;
  -- Izinkan REJECT pada pesanan DITERIMA atau DALAM_PENGERJAAN.
  if v_order.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
    raise exception 'Harga hanya dapat ditolak saat pesanan berstatus DITERIMA atau DALAM_PENGERJAAN';
  end if;
  if coalesce(v_order.price_status, '') <> 'DIAJUKAN' then
    raise exception 'Belum ada pengajuan harga yang dapat ditolak';
  end if;
  if v_order.proposed_service_amount is null or v_order.proposed_service_amount <= 0 then
    raise exception 'Nominal pengajuan harga tidak valid';
  end if;
  select exists(select 1 from public.finance_transactions ft where ft.order_id = p_order_id) into v_has_finance;
  if v_has_finance or v_order.handover is not null then
    raise exception 'Harga tidak dapat ditolak karena proses serah terima/tagihan sudah berjalan';
  end if;

  v_history := coalesce(v_order.price_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'type', 'REJECTED',
    'amount', v_order.proposed_service_amount,
    'breakdown', coalesce(v_order.proposed_breakdown, '[]'::jsonb),
    'reason', v_reason,
    'by', v_uid,
    'byName', coalesce(nullif(v_profile.full_name, ''), v_profile.email, 'Pelanggan'),
    'at', v_now
  ));

  update public.orders
  set price_status = 'DITOLAK',
      price_rejected_reason = v_reason,
      price_history = v_history,
      updated_at = v_now
  where id = p_order_id;

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'DITOLAK');
end;
$$;

revoke all on function public.client_reject_price(uuid, text) from public;
revoke all on function public.client_reject_price(uuid, text) from anon;
grant execute on function public.client_reject_price(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
