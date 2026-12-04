alter table public.vom_reminders
add column if not exists reminder_type text not null default 'custom';

alter table public.vom_reminders
drop constraint if exists vom_reminders_reminder_type_check;

alter table public.vom_reminders
add constraint vom_reminders_reminder_type_check
check (reminder_type in ('reorder', 'custom'));

update public.vom_reminders
set reminder_type = 'reorder'
where note ilike '%Automatikus újrarendelési emlékeztető%';
