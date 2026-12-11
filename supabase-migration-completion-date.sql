-- Újrarendelési ciklus: a rendelés teljesítésének dátuma
alter table public.vom_orders
add column if not exists completed_at date;

create index if not exists vom_orders_completed_at_idx
on public.vom_orders(completed_at);
