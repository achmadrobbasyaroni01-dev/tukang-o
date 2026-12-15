begin;

-- ===========================================================================
-- M14 - FINAL SECURITY CHECK: aktor tukang wajib approved + aktif.
--
-- Risiko yang ditutup:
--   RLS public.is_tukang() hanya memeriksa role. Jalur direct UPDATE
--   public.orders karena itu dapat dipakai tukang pending/nonaktif untuk:
--     - mengklaim order MENUNGGU_TUKANG -> DITERIMA tanpa RPC;
--     - mengubah progres/checklist pada order miliknya;
--     - mengajukan handover ke MENUNGGU_SERAH_TERIMA.
--   Jalur direct INSERT public.withdrawals juga hanya memeriksa role.
--
-- Trigger ini memvalidasi profil aktor di database, sehingga berlaku untuk
-- direct UPDATE/INSERT maupun RPC. Alur bisnis tidak diubah:
--     - tukang approved + aktif tetap dapat bekerja seperti biasa;
--     - klaim direct juga mengikuti syarat membership dan deposit RPC;
--     - service_role / SQL Editor (tanpa JWT) tetap diizinkan untuk administrasi;
--     - pelanggan dan admin tidak terpengaruh.
-- ===========================================================================

drop trigger if exists enforce_handover_actor_eligible on public.orders;
drop function if exists public.enforce_handover_actor_eligible();

create or replace function public.enforce_tukang_order_actor_eligible()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  v_profile public.profiles%rowtype;
  v_membership public.memberships%rowtype;
  v_balance integer := 0;
  v_active_orders integer := 0;
  v_required integer := 0;
begin
  if tg_op <> 'UPDATE' then
    return new;
  end if;

  if auth.jwt() is null or v_jwt_role = 'service_role' then
    return new;
  end if;

  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    return new;
  end if;

  if lower(coalesce(v_profile.role, '')) <> 'tukang' then
    return new;
  end if;

  -- Hanya order yang dimiliki atau sedang diklaim oleh tukang ini.
  if old.tukang_id is distinct from v_uid
     and new.tukang_id is distinct from v_uid then
    return new;
  end if;

  if v_profile.approval_status <> 'approved' then
    raise exception 'Akun tukang belum disetujui admin';
  end if;

  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun tukang tidak aktif';
  end if;

  -- Klaim direct harus mengikuti syarat yang sama dengan tukang_accept_order.
  if old.status = 'MENUNGGU_TUKANG'
     and new.status = 'DITERIMA'
     and new.tukang_id = v_uid then
    select * into v_membership from public.memberships where tukang_id = v_uid;
    if not found
       or v_membership.expires_at is null
       or v_membership.expires_at <= now() then
      raise exception 'Membership aktif diperlukan untuk menerima pekerjaan';
    end if;

    select coalesce(balance, 0) into v_balance
    from public.tukang_wallets where tukang_id = v_uid;
    v_balance := coalesce(v_balance, 0);

    select count(*) into v_active_orders
    from public.orders
    where tukang_id = v_uid
      and status in ('DITERIMA', 'DALAM_PENGERJAAN', 'MENUNGGU_SERAH_TERIMA');

    v_required := 2000 * (v_active_orders + 1);
    if v_balance < v_required then
      raise exception 'Saldo deposit tidak mencukupi. Dibutuhkan % untuk % pekerjaan aktif. Silakan top-up deposit.', v_required, v_active_orders + 1;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_tukang_order_actor_eligible() from public;
revoke all on function public.enforce_tukang_order_actor_eligible() from anon;
revoke all on function public.enforce_tukang_order_actor_eligible() from authenticated;

drop trigger if exists enforce_tukang_order_actor_eligible on public.orders;
create trigger enforce_tukang_order_actor_eligible
  before update on public.orders
  for each row execute function public.enforce_tukang_order_actor_eligible();

create or replace function public.enforce_tukang_withdrawal_actor_eligible()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_jwt_role text := coalesce(auth.jwt() ->> 'role', '');
  v_profile public.profiles%rowtype;
begin
  if tg_op <> 'INSERT' then
    return new;
  end if;

  if auth.jwt() is null or v_jwt_role = 'service_role' then
    return new;
  end if;

  if v_uid is null then
    raise exception 'Sesi login tidak ditemukan';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    raise exception 'Profil tukang tidak ditemukan';
  end if;

  if lower(coalesce(v_profile.role, '')) <> 'tukang' then
    raise exception 'Hanya tukang yang dapat mengajukan penarikan';
  end if;

  if new.tukang_id is distinct from v_uid then
    raise exception 'Penarikan hanya dapat diajukan untuk akun sendiri';
  end if;

  if v_profile.approval_status <> 'approved' then
    raise exception 'Akun tukang belum disetujui admin';
  end if;

  if coalesce(v_profile.is_active, true) is not true then
    raise exception 'Akun tukang tidak aktif';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_tukang_withdrawal_actor_eligible() from public;
revoke all on function public.enforce_tukang_withdrawal_actor_eligible() from anon;
revoke all on function public.enforce_tukang_withdrawal_actor_eligible() from authenticated;

drop trigger if exists enforce_tukang_withdrawal_actor_eligible on public.withdrawals;
create trigger enforce_tukang_withdrawal_actor_eligible
  before insert on public.withdrawals
  for each row execute function public.enforce_tukang_withdrawal_actor_eligible();

commit;
