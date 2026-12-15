begin;

-- ---------------------------------------------------------------------------
-- Koreksi lanjutan untuk negosiasi harga.
-- Aman dijalankan setelah 20261209000000_tukang_o_finance.sql.
-- Tidak mengubah migration lama. Idempotent untuk objek yang dibuat di sini.
-- ---------------------------------------------------------------------------

alter table public.orders
  add column if not exists price_status text not null default 'BELUM_DIAJUKAN',
  add column if not exists proposed_service_amount integer,
  add column if not exists proposed_breakdown jsonb not null default '[]'::jsonb,
  add column if not exists proposed_at timestamptz,
  add column if not exists proposed_by uuid references public.profiles(id) on delete set null,
  add column if not exists proposed_note text,
  add column if not exists agreed_service_amount integer,
  add column if not exists agreed_breakdown jsonb not null default '[]'::jsonb,
  add column if not exists agreed_at timestamptz,
  add column if not exists agreed_by uuid references public.profiles(id) on delete set null,
  add column if not exists price_rejected_reason text,
  add column if not exists price_history jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'orders_price_status_check' and conrelid = 'public.orders'::regclass
  ) then
    alter table public.orders
      add constraint orders_price_status_check
      check (price_status in ('BELUM_DIAJUKAN', 'DIAJUKAN', 'DITOLAK', 'DISEPAKATI'));
  end if;
end $$;

create index if not exists orders_price_status_idx on public.orders (price_status, updated_at desc);

update public.orders
set
  price_history = case
    when jsonb_typeof(price_history) = 'array' then price_history
    else '[]'::jsonb
  end || jsonb_build_array(jsonb_build_object(
    'type', 'LEGACY_ESTIMATE',
    'amount', total_cost,
    'breakdown', coalesce(cost_breakdown, '[]'::jsonb),
    'recordedAt', now(),
    'note', 'Order dibuat sebelum fitur negosiasi harga. Harga diperlakukan sebagai estimasi/legacy yang dikunci oleh data transaksi lama.'
  )),
  price_status = case when coalesce(price_status, 'BELUM_DIAJUKAN') = 'BELUM_DIAJUKAN' then 'BELUM_DIAJUKAN' else price_status end
where coalesce(total_cost, 0) > 0
  and status not in ('SELESAI', 'DIBATALKAN')
  and coalesce(price_status, 'BELUM_DIAJUKAN') in ('BELUM_DIAJUKAN', 'DIAJUKAN', 'DITOLAK')
  and agreed_service_amount is null
  and proposed_service_amount is null
  and not exists (
    select 1 from jsonb_array_elements(
      case when jsonb_typeof(price_history) = 'array' then price_history else '[]'::jsonb end
    ) h
    where h ->> 'type' in ('LEGACY_ESTIMATE', 'PROPOSED', 'APPROVED', 'REJECTED')
  );

create or replace function public._is_legacy_price_order(p_order public.orders)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from jsonb_array_elements(
      case when jsonb_typeof(p_order.price_history) = 'array' then p_order.price_history else '[]'::jsonb end
    ) h
    where h ->> 'type' = 'LEGACY_ESTIMATE'
  );
$$;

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
  if v_order.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
    raise exception 'Harga hanya dapat diajukan pada pesanan yang sudah diterima dan belum selesai';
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

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'DIAJUKAN', 'amount', p_service_amount);
end;
$$;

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
  if v_order.status <> 'DITERIMA' then
    raise exception 'Harga hanya dapat disetujui saat pesanan berstatus DITERIMA';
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

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'DISEPAKATI', 'amount', v_order.proposed_service_amount);
end;
$$;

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
  if v_order.status <> 'DITERIMA' then
    raise exception 'Harga hanya dapat ditolak saat pesanan berstatus DITERIMA';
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

-- ---------------------------------------------------------------------------
-- Guard: cegah pengerjaan/handover sebelum harga final sah.
-- - Order baru: wajib DISEPAKATI.
-- - Order legacy (pra-fitur, ditandai LEGACY_ESTIMATE, tanpa negosiasi baru):
--   boleh diproses agar tidak terkunci permanen.
-- - Order dengan finance_transactions/handover lama yang sudah berjalan: boleh.
-- ---------------------------------------------------------------------------
create or replace function public.enforce_order_price_agreement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_legacy boolean := false;
begin
  if tg_op <> 'UPDATE' then return new; end if;
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then return new; end if;
  if coalesce(current_setting('app.bypass_price_guard', true), '') = '1' then return new; end if;

  if new.status is not distinct from old.status
     and new.checklist is not distinct from old.checklist
     and new.notas is not distinct from old.notas
     and new.handover is not distinct from old.handover then
    return new;
  end if;

  -- Pengerjaan lapangan tidak memerlukan negosiasi harga in-app. Harga final
  -- dicatat tukang saat handover (proposal 2.3.4); kolom harga tetap dilindungi
  -- oleh protect_order_changes.
  if old.status in ('DITERIMA', 'DALAM_PENGERJAAN')
     and new.status in ('DITERIMA', 'DALAM_PENGERJAAN') then
    return new;
  end if;

  if coalesce(new.price_status, 'BELUM_DIAJUKAN') = 'DISEPAKATI' and new.agreed_service_amount is not null then
    return new;
  end if;

  -- Serah terima dengan harga final yang dicatat tukang (proposal 2.3.4)
  -- tidak memerlukan negosiasi in-app.
  if old.status in ('DITERIMA', 'DALAM_PENGERJAAN')
     and new.status = 'MENUNGGU_SERAH_TERIMA'
     and exists (
       select 1 from jsonb_array_elements(
         case when jsonb_typeof(new.price_history) = 'array' then new.price_history else '[]'::jsonb end
       ) h where h ->> 'type' = 'FINAL_PRICE'
     ) then
    return new;
  end if;

  if exists (select 1 from public.finance_transactions ft where ft.order_id = new.id) then
    return new;
  end if;

  v_legacy := public._is_legacy_price_order(new);
  if v_legacy
     and coalesce(new.price_status, 'BELUM_DIAJUKAN') in ('BELUM_DIAJUKAN', 'DITOLAK')
     and new.agreed_service_amount is null
     and new.proposed_service_amount is null then
    return new;
  end if;

  if new.status in ('DALAM_PENGERJAAN', 'MENUNGGU_SERAH_TERIMA')
     or new.checklist is distinct from old.checklist
     or new.notas is distinct from old.notas
     or new.handover is distinct from old.handover then
    raise exception 'Harga jasa harus disepakati pelanggan sebelum pekerjaan dilanjutkan.';
  end if;

  return new;
end;
$$;

drop trigger if exists enforce_order_price_agreement on public.orders;
create trigger enforce_order_price_agreement
  before update on public.orders
  for each row execute function public.enforce_order_price_agreement();

-- ---------------------------------------------------------------------------
-- Submit handover: sesuai proposal 2.3.4, tukang memasukkan harga jasa final
-- secara manual setelah pekerjaan selesai. Negosiasi in-app BUKAN prasyarat.
-- Jika harga pernah disepakati lewat RPC lama, nominal harus sama.
-- total_cost historis tidak pernah dipakai sebagai pengganti harga final.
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

  -- Harga final wajib diinput tukang setelah pekerjaan selesai (proposal 2.3.4).
  if p_service_amount is null or p_service_amount <= 0 or p_service_amount > 1000000000 then
    raise exception 'Masukkan harga jasa final yang valid dan telah disepakati dengan pelanggan';
  end if;
  v_amount := p_service_amount;

  if coalesce(v_order.price_status, 'BELUM_DIAJUKAN') = 'DISEPAKATI'
     and v_order.agreed_service_amount is not null
     and v_amount is distinct from v_order.agreed_service_amount then
    raise exception 'Nominal harus sama dengan harga yang telah tercatat (Rp %).', v_order.agreed_service_amount;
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

  -- Pembayaran tunai belum diterima saat serah terima diajukan.
  -- Tukang mengonfirmasi pembayaran diterima setelah pelanggan membayar (M13).
  insert into public.finance_transactions (
    order_id, tukang_id, customer_id, service_amount, platform_fee, total_amount,
    payment_method, payment_status
  )
  values (
    p_order_id, v_uid, v_order.customer_id, v_amount, 2000, v_amount + 2000,
    'CASH', 'PENDING'
  );

  return jsonb_build_object('ok', true, 'already_submitted', false, 'total_amount', v_amount + 2000, 'service_amount', v_amount);
end;
$$;

revoke all on function public.tukang_propose_price(uuid, integer, jsonb, text) from public;
revoke all on function public.client_approve_price(uuid) from public;
revoke all on function public.client_reject_price(uuid, text) from public;
revoke all on function public.tukang_submit_handover(uuid, integer) from public;
revoke all on function public._is_legacy_price_order(public.orders) from public;

-- Default privileges memberi EXECUTE eksplisit ke anon; cabut eksplisit juga.
revoke all on function public.tukang_propose_price(uuid, integer, jsonb, text) from anon;
revoke all on function public.client_approve_price(uuid) from anon;
revoke all on function public.client_reject_price(uuid, text) from anon;
revoke all on function public.tukang_submit_handover(uuid, integer) from anon;
revoke all on function public._is_legacy_price_order(public.orders) from anon;

grant execute on function public.tukang_propose_price(uuid, integer, jsonb, text) to authenticated, service_role;
grant execute on function public.client_approve_price(uuid) to authenticated, service_role;
grant execute on function public.client_reject_price(uuid, text) to authenticated, service_role;
grant execute on function public.tukang_submit_handover(uuid, integer) to authenticated, service_role;

commit;
