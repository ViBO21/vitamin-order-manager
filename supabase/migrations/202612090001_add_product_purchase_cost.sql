-- Bruttó beszerzési árak és historikus rendelési költségek
alter table public.vom_products
  add column if not exists cost_price numeric(12,2);

alter table public.vom_order_items
  add column if not exists cost_unit_price numeric(12,2);

create index if not exists vom_order_items_order_id_idx
  on public.vom_order_items(order_id);
