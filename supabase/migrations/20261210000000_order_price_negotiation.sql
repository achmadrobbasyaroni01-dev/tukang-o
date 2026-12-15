
-- ----------------------------------------------------------------------------
-- 5. RPC: Client menyetujui harga
-- ----------------------------------------------------------------------------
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
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil pelanggan tidak ditemukan';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_order.customer_id is distinct from v_uid then
    raise exception 'Hanya pemilik pesanan yang dapat menyetujui harga';
  end if;
  if coalesce(v_order.price_status, 'BELUM_DIAJUKAN') = 'DISEPAKATI' then
    return jsonb_build_object('ok', true, 'already_agreed', true, 'amount', v_order.agreed_service_amount);
  end if;
  if coalesce(v_order.price_status, '') <> 'DIAJUKAN' then
    raise exception 'Belum ada pengajuan harga yang dapat disetujui';
  end if;
  if v_order.status in ('DIBATALKAN', 'SELESAI') then
    raise exception 'Status pesanan tidak memungkinkan persetujuan harga';
  end if;
  if v_order.proposed_service_amount is null or v_order.proposed_service_amount <= 0 then
    raise exception 'Nominal pengajuan harga tidak valid';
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

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
  values (
    v_uid,
    'approve_order_price',
    'orders',
    p_order_id::text,
    'Pelanggan menyetujui harga jasa yang diajukan tukang',
    jsonb_build_object('amount', v_order.proposed_service_amount)
  );

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'DISEPAKATI', 'amount', v_order.proposed_service_amount);
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. RPC: Client menolak harga
-- ----------------------------------------------------------------------------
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
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;
  if v_reason is not null and length(v_reason) > 500 then
    raise exception 'Alasan penolakan terlalu panjang';
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil pelanggan tidak ditemukan';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_order.customer_id is distinct from v_uid then
    raise exception 'Hanya pemilik pesanan yang dapat menolak harga';
  end if;
  if coalesce(v_order.price_status, '') <> 'DIAJUKAN' then
    raise exception 'Belum ada pengajuan harga yang dapat ditolak';
  end if;
  if v_order.status in ('DIBATALKAN', 'SELESAI', 'MENUNGGU_SERAH_TERIMA') then
    raise exception 'Status pesanan tidak memungkinkan penolakan harga';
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

  insert into public.admin_activity_logs (admin_id, action, target_type, target_id, description, metadata)
  values (
    v_uid,
    'reject_order_price',
    'orders',
    p_order_id::text,
    'Pelanggan menolak pengajuan harga jasa',
    jsonb_build_object('amount', v_order.proposed_service_amount, 'reason', v_reason)
  );

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'DITOLAK');
end;
$$;

-- ----------------------------------------------------------------------------
-- 7. Guard: jangan lanjutkan pengerjaan/handover sebelum harga disepakati
--    (kecuali order lama legacy yang sudah ditandai LEGACY_ESTIMATE,
--     atau order yang sudah punya bill/finance transaction).
-- ----------------------------------------------------------------------------
create or replace function public.enforce_order_price_agreement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_has_legacy boolean := false;
begin
  if tg_op <> 'UPDATE' then
    return new;
  end if;
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role' then
    return new;
  end if;
  if coalesce(current_setting('app.bypass_price_guard', true), '') = '1' then
    return new;
  end if;
  if new.status is not distinct from old.status
     and new.checklist is not distinct from old.checklist
     and new.notas is not distinct from old.notas
     and new.handover is not distinct from old.handover then
    return new;
  end if;
  if coalesce(new.price_status, 'BELUM_DIAJUKAN') = 'DISEPAKATI' then
    return new;
  end if;
  if exists (select 1 from public.finance_transactions ft where ft.order_id = new.id) then
    return new;
  end if;
  select exists (
    select 1 from jsonb_array_elements(coalesce(new.price_history, '[]'::jsonb)) h
    where h ->> 'type' = 'LEGACY_ESTIMATE'
  ) into v_has_legacy;
  if v_has_legacy and old.handover is not null then
    return new;
  end if;
  -- Boleh accept/negosiasi; blokir progres pengerjaan sebelum harga disepakati.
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

-- ----------------------------------------------------------------------------
-- 8. Perbarui tukang_submit_handover: wajib harga DISEPAKATI
-- ----------------------------------------------------------------------------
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
begin
  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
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
    return jsonb_build_object('ok', true, 'already_submitted', true, 'total_amount', v_finance.total_amount);
  end if;

  if v_order.status not in ('DITERIMA', 'DALAM_PENGERJAAN') then
    raise exception 'Status pesanan tidak memungkinkan pengajuan serah terima';
  end if;

  if coalesce(v_order.price_status, 'BELUM_DIAJUKAN') <> 'DISEPAKATI' or v_order.agreed_service_amount is null then
    raise exception 'Harga jasa belum disepakati. Ajukan harga dan tunggu persetujuan pelanggan.';
  end if;

  v_amount := v_order.agreed_service_amount;
  if p_service_amount is not null and p_service_amount is distinct from v_amount then
    raise exception 'Nominal harus sama dengan harga jasa yang telah disepakati (Rp %).', v_amount;
  end if;
  if v_amount <= 0 or v_amount > 1000000000 then
    raise exception 'Harga jasa yang disepakati tidak valid';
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
    p_order_id, v_uid, v_order.customer_id, v_amount, 2000, v_amount + 2000,
    'CASH', 'CASH_CONFIRMED', now()
  );

  return jsonb_build_object('ok', true, 'already_submitted', false, 'total_amount', v_amount + 2000, 'service_amount', v_amount);
end;
$$;

-- ----------------------------------------------------------------------------
-- 8. Hak akses RPC
-- ----------------------------------------------------------------------------
revoke all on function public.tukang_propose_price(uuid, integer, jsonb, text) from public;
revoke all on function public.client_approve_price(uuid) from public;
revoke all on function public.client_reject_price(uuid, text) from public;
revoke all on function public.tukang_submit_handover(uuid, integer) from public;

grant execute on function public.tukang_propose_price(uuid, integer, jsonb, text) to authenticated, service_role;
grant execute on function public.client_approve_price(uuid) to authenticated, service_role;
grant execute on function public.client_reject_price(uuid, text) to authenticated, service_role;
grant execute on function public.tukang_submit_handover(uuid, integer) to authenticated, service_role;

commit;

