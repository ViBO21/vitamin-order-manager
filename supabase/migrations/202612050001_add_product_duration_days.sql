alter table public.vom_products
add column if not exists duration_days integer;

alter table public.vom_products
drop constraint if exists vom_products_duration_days_positive;

alter table public.vom_products
add constraint vom_products_duration_days_positive
check (duration_days is null or duration_days > 0);