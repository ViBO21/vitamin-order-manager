create table if not exists public.vom_shop_product_notifications (
  id uuid primary key default gen_random_uuid(),
  supplier text not null check (supplier in ('vitaminsandshakes','termeszetes')),
  supplier_product_id text not null,
  product_name text not null,
  source_url text not null,
  discovered_at timestamptz not null default now(),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint vom_shop_product_notifications_product_unique
    unique (supplier, supplier_product_id)
);

create index if not exists vom_shop_product_notifications_unread_idx
  on public.vom_shop_product_notifications (discovered_at desc)
  where read_at is null;

alter table public.vom_shop_product_notifications enable row level security;

drop policy if exists vom_shop_product_notifications_owner_select
  on public.vom_shop_product_notifications;
create policy vom_shop_product_notifications_owner_select
  on public.vom_shop_product_notifications
  for select to authenticated
  using (exists (select 1 from public.vom_products));

drop policy if exists vom_shop_product_notifications_owner_update
  on public.vom_shop_product_notifications;
create policy vom_shop_product_notifications_owner_update
  on public.vom_shop_product_notifications
  for update to authenticated
  using (exists (select 1 from public.vom_products))
  with check (exists (select 1 from public.vom_products));

grant select, update on public.vom_shop_product_notifications to authenticated;

drop policy if exists vom_shop_product_notifications_owner_insert
  on public.vom_shop_product_notifications;
create policy vom_shop_product_notifications_owner_insert
  on public.vom_shop_product_notifications
  for insert to authenticated
  with check (exists (select 1 from public.vom_products));

grant insert on public.vom_shop_product_notifications to authenticated;
