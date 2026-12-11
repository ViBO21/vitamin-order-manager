-- Run in Supabase SQL Editor AFTER deploying both Edge Functions; rerun to update the schedule.
-- The sender checks every minute and delivers each reminder at its Budapest due_time.
-- BEFORE RUNNING: replace both placeholders below with this project's Supabase URL and the exact PUSH_CRON_SECRET saved in Edge Function Secrets.
-- Never run this setup script against production just to refresh code; it recreates the cron schedule.
create table if not exists public.vom_push_subscriptions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.vom_push_subscriptions enable row level security;
drop policy if exists "Users manage own push subscriptions" on public.vom_push_subscriptions;
create policy "Users manage own push subscriptions" on public.vom_push_subscriptions for all to authenticated
  using(auth.uid()=user_id) with check(auth.uid()=user_id);
alter table public.vom_reminders add column if not exists push_sent_at timestamptz;
create index if not exists vom_reminders_due_push_idx on public.vom_reminders(due_date) where completed=false and push_sent_at is null;
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists supabase_vault with schema vault;
do $vault$ begin
  if not exists (select 1 from vault.secrets where name='vom_project_url') then
    perform vault.create_secret('REPLACE_WITH_YOUR_SUPABASE_PROJECT_URL','vom_project_url');
  end if;
  if not exists (select 1 from vault.secrets where name='vom_push_cron_secret') then
    perform vault.create_secret('REPLACE_WITH_THE_SAME_PUSH_CRON_SECRET','vom_push_cron_secret');
  end if;
end $vault$;
select cron.unschedule(jobid) from cron.job where jobname='vom-send-push-reminders';
select cron.schedule('vom-send-push-reminders','* * * * *',$$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='vom_project_url') || '/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='vom_push_cron_secret')),
    body := jsonb_build_object('source','pg_cron')
  );
$$);
