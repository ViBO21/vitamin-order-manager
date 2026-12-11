-- Vitamin Order Manager - initial database setup for a NEW Supabase project
-- IMPORTANT:
-- 1) This script creates/extends only vom_* tables. It does not modify the legacy tables.
-- 2) RLS is enabled on every app table. No anon/public access is granted.
-- 3) On a NEW Supabase project, replace the all-zero owner UUID below with the
--    intended owner's auth.users.id BEFORE running this script.
-- 4) On an EXISTING project, existing "Owner only ..." policies are preserved.
--    The old unsafe "Team manage ..." policies are removed if present.
-- 5) This is an initial setup script, not a production migration. Use versioned migrations for later changes.

create extension if not exists pgcrypto;

-- Customers
create table if not exists public.vom_customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  note text,
  created_at timestamptz not null default now()
);

-- Products
create table if not exists public.vom_products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku text,
  price numeric(12,2),
  cost_price numeric(12,2),
  duration_days integer,
  settlement_type text not null default 'purchase'
    check (settlement_type in ('purchase','commission')),
  created_at timestamptz not null default now(),
  constraint vom_products_duration_days_positive
    check (duration_days is null or duration_days > 0)
);

alter table public.vom_products add column if not exists price numeric(12,2);
alter table public.vom_products add column if not exists cost_price numeric(12,2);
alter table public.vom_products add column if not exists duration_days integer;
alter table public.vom_products add column if not exists settlement_type text not null default 'purchase';

-- Orders
create table if not exists public.vom_orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.vom_customers(id) on delete restrict,
  order_date date not null default current_date,
  order_number text,
  status text not null default 'Megrendelve',
  total numeric(12,2) not null default 0,
  notes text,
  completed_at date,
  created_at timestamptz not null default now()
);

alter table public.vom_orders add column if not exists completed_at date;

create index if not exists vom_orders_completed_at_idx
  on public.vom_orders(completed_at);

-- Order items (store price/cost/settlement snapshots per order line)
create table if not exists public.vom_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.vom_orders(id) on delete cascade,
  product_id uuid references public.vom_products(id) on delete set null,
  product_name text not null,
  quantity numeric(12,2) not null default 1,
  unit_price numeric(12,2) not null default 0,
  cost_unit_price numeric(12,2),
  settlement_type text,
  created_at timestamptz not null default now()
);

alter table public.vom_order_items add column if not exists cost_unit_price numeric(12,2);
alter table public.vom_order_items add column if not exists settlement_type text;

create index if not exists vom_order_items_order_id_idx
  on public.vom_order_items(order_id);

-- Reminders
create table if not exists public.vom_reminders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.vom_customers(id) on delete cascade,
  product_name text,
  due_date date not null,
  due_time time,
  note text,
  completed boolean not null default false,
  push_sent_at timestamptz,
  reminder_type text not null default 'custom'
    check (reminder_type in ('reorder','custom')),
  order_id uuid references public.vom_orders(id) on delete cascade,
  quantity integer,
  duration_days integer,
  reorder_status text not null default 'pending'
    check (reorder_status in ('pending','recorded','completed')),
  followup_order_id uuid references public.vom_orders(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint vom_reminders_quantity_positive check (quantity is null or quantity > 0),
  constraint vom_reminders_duration_days_positive check (duration_days is null or duration_days > 0)
);

alter table public.vom_reminders add column if not exists due_time time;
alter table public.vom_reminders add column if not exists push_sent_at timestamptz;
alter table public.vom_reminders add column if not exists reminder_type text not null default 'custom';
alter table public.vom_reminders add column if not exists order_id uuid references public.vom_orders(id) on delete cascade;
alter table public.vom_reminders add column if not exists quantity integer;
alter table public.vom_reminders add column if not exists duration_days integer;
alter table public.vom_reminders add column if not exists reorder_status text not null default 'pending';
alter table public.vom_reminders add column if not exists followup_order_id uuid references public.vom_orders(id) on delete set null;

-- Push subscriptions
create table if not exists public.vom_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Add missing constraints safely (without dropping/replacing unrelated constraints).
do $$
begin
  if not exists (select 1 from pg_constraint where conname='vom_products_settlement_type_check' and conrelid='public.vom_products'::regclass) then
    alter table public.vom_products add constraint vom_products_settlement_type_check
      check (settlement_type in ('purchase','commission'));
  end if;
  if not exists (select 1 from pg_constraint where conname='vom_products_duration_days_positive' and conrelid='public.vom_products'::regclass) then
    alter table public.vom_products add constraint vom_products_duration_days_positive
      check (duration_days is null or duration_days > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname='vom_order_items_settlement_type_check' and conrelid='public.vom_order_items'::regclass) then
    alter table public.vom_order_items add constraint vom_order_items_settlement_type_check
      check (settlement_type is null or settlement_type in ('purchase','commission'));
  end if;
  if not exists (select 1 from pg_constraint where conname='vom_reminders_reorder_status_check' and conrelid='public.vom_reminders'::regclass) then
    alter table public.vom_reminders add constraint vom_reminders_reorder_status_check
      check (reorder_status in ('pending','recorded','completed'));
  end if;
  if not exists (select 1 from pg_constraint where conname='vom_reminders_quantity_positive' and conrelid='public.vom_reminders'::regclass) then
    alter table public.vom_reminders add constraint vom_reminders_quantity_positive
      check (quantity is null or quantity > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname='vom_reminders_duration_days_positive' and conrelid='public.vom_reminders'::regclass) then
    alter table public.vom_reminders add constraint vom_reminders_duration_days_positive
      check (duration_days is null or duration_days > 0);
  end if;
end $$;

create index if not exists vom_reminders_order_id_idx
  on public.vom_reminders(order_id)
  where order_id is not null;

create index if not exists vom_reminders_followup_order_id_idx
  on public.vom_reminders(followup_order_id);

-- Row Level Security: deny by default, then allow only the configured owner.
alter table public.vom_customers enable row level security;
alter table public.vom_products enable row level security;
alter table public.vom_orders enable row level security;
alter table public.vom_order_items enable row level security;
alter table public.vom_reminders enable row level security;
alter table public.vom_push_subscriptions enable row level security;

-- Remove the broad policies from the previous installer if they exist.
drop policy if exists "Team manage customers" on public.vom_customers;
drop policy if exists "Team manage products" on public.vom_products;
drop policy if exists "Team manage orders" on public.vom_orders;
drop policy if exists "Team manage order items" on public.vom_order_items;
drop policy if exists "Team manage reminders" on public.vom_reminders;

-- On a fresh database, install a locked owner policy. Replace this UUID above
-- before first execution. Existing owner policies are left untouched.
do $$
declare
  owner_placeholder constant uuid := '00000000-0000-0000-0000-000000000000';
  t text;
  policy_name text;
begin
  if owner_placeholder = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Setup stopped: replace owner_placeholder with the intended auth.users.id before running supabase-setup.sql.';
  end if;

  foreach t in array array['vom_customers','vom_products','vom_orders','vom_order_items','vom_reminders'] loop
    policy_name := case t
      when 'vom_customers' then 'Owner only customers'
      when 'vom_products' then 'Owner only products'
      when 'vom_orders' then 'Owner only orders'
      when 'vom_order_items' then 'Owner only order items'
      else 'Owner only reminders'
    end;
    if not exists (
      select 1 from pg_policies
      where schemaname='public' and tablename=t and policyname=policy_name
    ) then
      execute format(
        'create policy %I on public.%I for all to authenticated using (auth.uid() = %L::uuid) with check (auth.uid() = %L::uuid)',
        policy_name,t,owner_placeholder,owner_placeholder
      );
    end if;
  end loop;
end $$;

-- Push subscriptions are private to the signed-in user who owns each endpoint.
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='vom_push_subscriptions'
      and policyname='Users manage own push subscriptions'
  ) then
    create policy "Users manage own push subscriptions"
      on public.vom_push_subscriptions for all to authenticated
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;
end $$;

-- No policy is created for anon or public. Keep RLS enabled.
