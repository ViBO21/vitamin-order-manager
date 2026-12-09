-- Vitamin Order Manager: app-specific tables. Does not overwrite your existing tables.
create extension if not exists pgcrypto;
create table if not exists public.vom_customers(id uuid primary key default gen_random_uuid(),name text not null,email text,phone text,note text,created_at timestamptz not null default now());
create table if not exists public.vom_products(id uuid primary key default gen_random_uuid(),name text not null,sku text,price numeric(12,2),cost_price numeric(12,2),created_at timestamptz not null default now());
  settlement_type text not null default 'purchase' check (settlement_type in ('purchase','commission')),
alter table public.vom_products add column if not exists cost_price numeric(12,2);
create table if not exists public.vom_orders(id uuid primary key default gen_random_uuid(),customer_id uuid not null references public.vom_customers(id) on delete restrict,order_date date not null default current_date,order_number text,status text not null default 'Rögzítve',total numeric(12,2) not null default 0,notes text,created_at timestamptz not null default now());
create table if not exists public.vom_order_items(id uuid primary key default gen_random_uuid(),order_id uuid not null references public.vom_orders(id) on delete cascade,product_id uuid references public.vom_products(id) on delete set null,product_name text not null,quantity numeric(12,2) not null default 1,unit_price numeric(12,2) not null default 0,cost_unit_price numeric(12,2),created_at timestamptz not null default now());
  settlement_type text,
alter table public.vom_order_items add column if not exists cost_unit_price numeric(12,2);
create index if not exists vom_order_items_order_id_idx on public.vom_order_items(order_id);
create table if not exists public.vom_reminders(id uuid primary key default gen_random_uuid(),customer_id uuid not null references public.vom_customers(id) on delete cascade,product_name text,due_date date not null,note text,completed boolean not null default false,created_at timestamptz not null default now());
alter table public.vom_reminders add column if not exists due_time time;
alter table public.vom_reminders add column if not exists reorder_status text not null default 'pending';
alter table public.vom_reminders add column if not exists followup_order_id uuid references public.vom_orders(id) on delete set null;
alter table public.vom_reminders drop constraint if exists vom_reminders_reorder_status_check;
alter table public.vom_reminders add constraint vom_reminders_reorder_status_check check (reorder_status in ('pending','recorded','completed'));
alter table public.vom_customers enable row level security; alter table public.vom_products enable row level security; alter table public.vom_orders enable row level security; alter table public.vom_order_items enable row level security; alter table public.vom_reminders enable row level security;
drop policy if exists "Team manage customers" on public.vom_customers; create policy "Team manage customers" on public.vom_customers for all to authenticated using(true) with check(true);
drop policy if exists "Team manage products" on public.vom_products; create policy "Team manage products" on public.vom_products for all to authenticated using(true) with check(true);
drop policy if exists "Team manage orders" on public.vom_orders; create policy "Team manage orders" on public.vom_orders for all to authenticated using(true) with check(true);
drop policy if exists "Team manage order items" on public.vom_order_items; create policy "Team manage order items" on public.vom_order_items for all to authenticated using(true) with check(true);
drop policy if exists "Team manage reminders" on public.vom_reminders; create policy "Team manage reminders" on public.vom_reminders for all to authenticated using(true) with check(true);
