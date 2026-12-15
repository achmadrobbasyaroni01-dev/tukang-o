begin;

-- ---------------------------------------------------------------------------
-- Perbaikan kompatibilitas negosiasi harga dengan trigger order lama.
--
-- Alur RPC harga menulis kolom negosiasi tanpa mengubah status pesanan.
-- Trigger 20261207000000 hanya mengizinkan transisi status untuk Tukang,
-- sehingga update harga ikut ditolak. Migration ini:
-- 1. Menambahkan konteks RPC privat per-backend (bukan GUC yang bisa diubah
--    pengguna) yang hanya dapat ditulis oleh RPC SECURITY DEFINER.
-- 2. Mengizinkan trigger order melewati pembatasan hanya untuk perubahan
--    kolom harga yang berasal dari konteks RPC tersebut, setelah memvalidasi
--    ulang aktor, role, status, dan kepemilikan.
-- 3. Menolak UPDATE langsung pengguna biasa terhadap kolom harga.
-- 4. Membatasi pengajuan harga hanya saat status pesanan tepat DITERIMA.
--
-- Tidak mengubah migration lama. Aman dijalankan setelah
-- 20261211030000_fix_order_price_negotiation.sql.
-- ---------------------------------------------------------------------------

create table if not exists public._order_price_rpc_context (
  backend_pid integer primary key,
  order_id uuid not null,
  action text not null check (action in ('PROPOSE', 'APPROVE', 'REJECT')),
  created_at timestamptz not null default now()
);

alter table public._order_price_rpc_context enable row level security;
revoke all on table public._order_price_rpc_context from public;
revoke all on table public._order_price_rpc_context from anon;
revoke all on table public._order_price_rpc_context from authenticated;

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
  if v_order.status <> 'DITERIMA' then
    raise exception 'Harga hanya dapat diajukan pada pesanan berstatus DITERIMA';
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

  insert into public._order_price_rpc_context (backend_pid, order_id, action)
  values (pg_backend_pid(), p_order_id, 'REJECT')
  on conflict (backend_pid) do update
  set order_id = excluded.order_id,
      action = excluded.action,
      created_at = now();

  update public.orders
  set price_status = 'DITOLAK',
      price_rejected_reason = v_reason,
      price_history = v_history,
      updated_at = v_now
  where id = p_order_id;

  delete from public._order_price_rpc_context where backend_pid = pg_backend_pid();

  return jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'DITOLAK');
end;
$$;

revoke all on function public.tukang_propose_price(uuid, integer, jsonb, text) from public;
revoke all on function public.client_approve_price(uuid) from public;
revoke all on function public.client_reject_price(uuid, text) from public;

-- Default privileges memberi EXECUTE eksplisit ke anon; cabut eksplisit juga.
revoke all on function public.tukang_propose_price(uuid, integer, jsonb, text) from anon;
revoke all on function public.client_approve_price(uuid) from anon;
revoke all on function public.client_reject_price(uuid, text) from anon;

grant execute on function public.tukang_propose_price(uuid, integer, jsonb, text) to authenticated, service_role;
grant execute on function public.client_approve_price(uuid) to authenticated, service_role;
grant execute on function public.client_reject_price(uuid, text) to authenticated, service_role;

commit;
