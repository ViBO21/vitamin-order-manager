alter table public.vom_shop_catalog_sync_state
  add column if not exists baseline_complete boolean not null default false;
alter table public.vom_shop_product_notifications
  add column if not exists push_sent_at timestamptz;
