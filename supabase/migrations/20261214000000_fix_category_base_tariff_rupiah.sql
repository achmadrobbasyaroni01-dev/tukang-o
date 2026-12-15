-- Root cause: categories.price_multiple bertipe numeric(5,2) sehingga hanya
-- mampu menyimpan nilai maksimum 999.99. Tarif Rupiah utuh (>= 1000) tidak
-- mungkin disimpan dan input "50.000" bisa lolos sebagai 50.
-- Perbaikan: ubah kolom ke integer (Rupiah utuh), lalu koreksi data yang
-- terlanjur tersimpan sebagai 50 akibat bug parsing/overflow.
alter table public.categories
  alter column price_multiple drop default;

alter table public.categories
  alter column price_multiple type integer
  using price_multiple::integer;

alter table public.categories
  alter column price_multiple set default 0;

update public.categories
set price_multiple = 50000,
    updated_at = now()
where name = 'listrik'
  and price_multiple = 50;

notify pgrst, 'reload schema';
