-- Link automatically generated reorder reminders to their source order.
-- Custom reminders keep order_id NULL and are not affected by order changes/deletions.
alter table public.vom_reminders
add column if not exists order_id uuid
references public.vom_orders(id) on delete cascade;

create index if not exists vom_reminders_order_id_idx
on public.vom_reminders(order_id)
where order_id is not null;
