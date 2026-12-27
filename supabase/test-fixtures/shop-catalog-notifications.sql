-- Test-only schema parity for supplier product discovery notifications.
-- Apply only to vitamin-order-manager-test (ocfktmzyriqbgckhnnji), never production.

create table if not exists public.vom_shop_catalog_sync_state (
  supplier text primary key,
  cursor_value integer not null default 0,
  last_started_at timestamptz,
  last_completed_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now(),
  baseline_complete boolean not null default false
);

create table if not exists public.vom_shop_product_notifications (
  id uuid primary key default gen_random_uuid(),
  supplier text not null,
  supplier_product_id text not null,
  product_name text not null,
  source_url text not null,
  discovered_at timestamptz not null default now(),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  push_sent_at timestamptz,
  unique (supplier, supplier_product_id)
);
alter table public.vom_shop_product_notifications enable row level security;
drop policy if exists vom_shop_product_notifications_owner_select on public.vom_shop_product_notifications;
create policy vom_shop_product_notifications_owner_select on public.vom_shop_product_notifications
  for select to authenticated using (exists(select 1 from public.vom_products));
drop policy if exists vom_shop_product_notifications_owner_update on public.vom_shop_product_notifications;
create policy vom_shop_product_notifications_owner_update on public.vom_shop_product_notifications
  for update to authenticated using (exists(select 1 from public.vom_products))
  with check (exists(select 1 from public.vom_products));
drop policy if exists vom_shop_product_notifications_owner_insert on public.vom_shop_product_notifications;
create policy vom_shop_product_notifications_owner_insert on public.vom_shop_product_notifications
  for insert to authenticated with check (exists(select 1 from public.vom_products));

insert into public.vom_shop_catalog_sync_state(supplier)
values ('termeszetes'), ('vitaminsandshakes')
on conflict (supplier) do nothing;
