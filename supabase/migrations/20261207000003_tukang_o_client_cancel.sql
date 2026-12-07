create or replace function public.protect_order_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  jwt_role text := coalesce(auth.jwt() ->> 'role', '');
begin
  if jwt_role = 'service_role' or auth.jwt() is null then
    return new;
  end if;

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

  if public.is_admin() then
    return new;
  end if;

  if auth.uid() = old.customer_id then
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

  if public.is_tukang() then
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

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'orders'
      and policyname = 'orders_cancel_own'
  ) then
    create policy "orders_cancel_own"
      on public.orders for update
      to authenticated
      using (
        auth.uid() = customer_id
        and status = 'MENUNGGU_TUKANG'
        and tukang_id is null
      )
      with check (
        auth.uid() = customer_id
        and status = 'DIBATALKAN'
        and tukang_id is null
      );
  end if;
end
$$;
