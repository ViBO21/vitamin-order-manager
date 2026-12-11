-- Link order-generated reminders to their source order.
-- Reminders created from an order (including its optional custom reminder)
-- are linked to that order and are removed if the source order is deleted.
-- Standalone custom reminders may keep order_id NULL.
alter table public.vom_reminders
add column if not exists order_id uuid
references public.vom_orders(id) on delete cascade;

create index if not exists vom_reminders_order_id_idx
on public.vom_reminders(order_id)
where order_id is not null;
