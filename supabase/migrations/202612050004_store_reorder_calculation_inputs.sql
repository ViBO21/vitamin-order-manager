-- Store the inputs needed to recalculate linked reorder reminders after an order date change.
alter table public.vom_reminders
add column if not exists quantity integer,
add column if not exists duration_days integer;

alter table public.vom_reminders
drop constraint if exists vom_reminders_quantity_positive,
drop constraint if exists vom_reminders_duration_days_positive;

alter table public.vom_reminders
add constraint vom_reminders_quantity_positive
check (quantity is null or quantity > 0),
add constraint vom_reminders_duration_days_positive
check (duration_days is null or duration_days > 0);
