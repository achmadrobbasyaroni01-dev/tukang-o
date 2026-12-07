insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'order-notas',
  'order-notas',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'order_notas_select'
  ) then
    create policy "order_notas_select"
      on storage.objects for select
      to authenticated
      using (
        bucket_id = 'order-notas'
        and exists (
          select 1
          from public.orders o
          where o.id::text = (storage.foldername(name))[1]
            and (
              o.customer_id = auth.uid()
              or o.tukang_id = auth.uid()
              or public.is_admin()
            )
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'order_notas_insert'
  ) then
    create policy "order_notas_insert"
      on storage.objects for insert
      to authenticated
      with check (
        bucket_id = 'order-notas'
        and public.is_tukang()
        and exists (
          select 1
          from public.orders o
          where o.id::text = (storage.foldername(name))[1]
            and o.tukang_id = auth.uid()
            and o.status in ('DITERIMA', 'DALAM_PENGERJAAN')
        )
      );
  end if;
end
$$;
