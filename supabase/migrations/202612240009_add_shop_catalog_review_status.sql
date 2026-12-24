alter table public.vom_shop_products
  add column if not exists catalog_status text not null default 'ready',
  add column if not exists catalog_issue text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid='public.vom_shop_products'::regclass
      and conname='vom_shop_products_catalog_status_check'
  ) then
    alter table public.vom_shop_products
      add constraint vom_shop_products_catalog_status_check
      check (catalog_status in ('ready','needs_review'));
  end if;
end $$;

create index if not exists vom_shop_products_catalog_status_idx
  on public.vom_shop_products(supplier, catalog_status, active);
