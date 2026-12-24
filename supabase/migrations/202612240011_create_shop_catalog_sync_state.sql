create table if not exists public.vom_shop_catalog_sync_state (
  supplier text primary key check (supplier in ('termeszetes','vitaminsandshakes')),
  cursor_value integer not null default 0,
  last_started_at timestamptz,
  last_completed_at timestamptz,
  last_error text,
  updated_at timestamptz not null default now()
);
insert into public.vom_shop_catalog_sync_state (supplier)
values ('termeszetes'), ('vitaminsandshakes')
on conflict (supplier) do nothing;
alter table public.vom_shop_catalog_sync_state enable row level security;
