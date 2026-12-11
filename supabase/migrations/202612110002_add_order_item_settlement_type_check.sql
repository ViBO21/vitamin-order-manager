-- Keep order-item settlement snapshots limited to supported calculation modes.
-- NULL remains allowed for legacy/incomplete historical rows.
alter table public.vom_order_items
  drop constraint if exists vom_order_items_settlement_type_check;

alter table public.vom_order_items
  add constraint vom_order_items_settlement_type_check
  check (settlement_type is null or settlement_type in ('purchase','commission'));
