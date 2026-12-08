-- Track the lifecycle of automatic reorder reminders and link the follow-up order.
alter table public.vom_reminders
  add column if not exists reorder_status text not null default 'pending',
  add column if not exists followup_order_id uuid references public.vom_orders(id) on delete set null;

alter table public.vom_reminders
  drop constraint if exists vom_reminders_reorder_status_check;

alter table public.vom_reminders
  add constraint vom_reminders_reorder_status_check
  check (reorder_status in ('pending', 'recorded', 'completed'));

create index if not exists vom_reminders_followup_order_id_idx
  on public.vom_reminders(followup_order_id);
