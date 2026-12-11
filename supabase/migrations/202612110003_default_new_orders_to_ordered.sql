-- New orders entered in this app have already been placed.
-- Keep the database default aligned with the application workflow.
alter table public.vom_orders
  alter column status set default 'Megrendelve';
