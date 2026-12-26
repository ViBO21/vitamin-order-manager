-- Test-only fixture for vitamin-order-manager-test (project ref: ocfktmzyriqbgckhnnji).
-- Never apply this file to production. It uses synthetic @example.invalid recipients only.

create schema if not exists extensions;
create extension if not exists pg_net with schema extensions;

create table if not exists public.vom_shop_push_test_events (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.vom_shop_reservations(id) on delete cascade,
  reservation_code text not null,
  recipient text not null,
  title text not null,
  body text not null,
  delivery_mode text not null check (delivery_mode = 'simulated'),
  delivered_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
alter table public.vom_shop_push_test_events enable row level security;
revoke all on public.vom_shop_push_test_events from anon, authenticated;
grant select on public.vom_shop_reservations to service_role;
grant insert, select on public.vom_shop_push_test_events to service_role;

create or replace function public.notify_owner_new_shop_reservation_test()
returns trigger
language plpgsql
security definer
set search_path = public, net, pg_temp
as $$
begin
  if new.reservation_code like 'VOM-TEST-%'
     and new.customer_email like '%@example.invalid' then
    perform net.http_post(
      url := 'https://ocfktmzyriqbgckhnnji.supabase.co/functions/v1/notify-new-shop-reservation-test',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', 'sb_publishable_7hcsXD7WJU2ayhWlfPZF6g_4pqP2NEi',
        'x-test-trigger-secret', '1xcRdLFGPSO5wpxEmoOg5_mI8TCC4G7sDVIlyxlojb4'
      ),
      body := jsonb_build_object('reservation_id', new.id),
      timeout_milliseconds := 10000
    );
  end if;
  return new;
end;
$$;
revoke all on function public.notify_owner_new_shop_reservation_test() from public, anon, authenticated;

drop trigger if exists trg_notify_owner_new_shop_reservation_test on public.vom_shop_reservations;
create trigger trg_notify_owner_new_shop_reservation_test
after insert on public.vom_shop_reservations
for each row execute function public.notify_owner_new_shop_reservation_test();

-- Verification after inserting a VOM-TEST-* reservation with an @example.invalid email:
-- select * from public.vom_shop_push_test_events order by created_at desc;
-- select status_code, content from net._http_response order by created desc limit 10;
