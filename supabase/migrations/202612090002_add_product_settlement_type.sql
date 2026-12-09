-- Termékek elszámolási módja és rendelési pillanatkép
alter table public.vom_products
  add column if not exists settlement_type text not null default 'purchase';

alter table public.vom_products
  drop constraint if exists vom_products_settlement_type_check;

alter table public.vom_products
  add constraint vom_products_settlement_type_check
  check (settlement_type in ('purchase', 'commission'));

alter table public.vom_order_items
  add column if not exists settlement_type text;
