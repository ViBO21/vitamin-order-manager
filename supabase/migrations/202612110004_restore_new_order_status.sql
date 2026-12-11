-- New orders must remain in the initial "Új" state until explicitly ordered.
alter table public.vom_orders
  alter column status set default 'Új';
