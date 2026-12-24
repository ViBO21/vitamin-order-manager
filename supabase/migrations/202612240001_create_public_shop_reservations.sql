-- Public catalog and reservation foundation for the VOM webshop.
-- Product prices are snapshots: V&S keeps EUR list price + daily EUR/HUF reference rate;
-- Termeszetes.com displays supplier gross price less 10%, with commission settlement.
create table if not exists public.vom_shop_products (
  id uuid primary key default gen_random_uuid(),
  supplier text not null check (supplier in ('vitaminsandshakes','termeszetes')),
  supplier_product_id text,
  source_url text not null,
  name text not null,
  brand text,
  description text,
  image_url text,
  category text,
  variant text,
  supplier_price numeric(12,2) not null check (supplier_price >= 0),
  supplier_currency text not null check (supplier_currency in ('EUR','HUF')),
  customer_price numeric(12,2) not null check (customer_price >= 0),
  customer_currency text not null check (customer_currency in ('EUR','HUF')),
  eur_huf_rate numeric(12,4),
  settlement_type text not null check (settlement_type in ('purchase','commission')),
  active boolean not null default true,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier, supplier_product_id, variant)
);
create index if not exists vom_shop_products_active_supplier_idx
  on public.vom_shop_products(active, supplier, category);

create table if not exists public.vom_shop_exchange_rates (
  id uuid primary key default gen_random_uuid(),
  base_currency text not null default 'EUR',
  quote_currency text not null default 'HUF',
  rate_date date not null,
  mid_rate numeric(12,4) not null check (mid_rate > 0),
  provider text not null,
  created_at timestamptz not null default now(),
  unique(base_currency, quote_currency, rate_date)
);

create table if not exists public.vom_shop_reservations (
  id uuid primary key default gen_random_uuid(),
  reservation_code text not null unique,
  customer_name text not null,
  customer_email text not null,
  customer_phone text,
  customer_note text,
  status text not null default 'Új'
    check (status in ('Új','Ellenőrzés alatt','Beszerzés alatt','Megrendelve','Teljesítve','Elutasítva')),
  total_amount numeric(12,2) not null default 0,
  currency text not null default 'HUF' check (currency in ('HUF','EUR')),
  submitted_at timestamptz not null default now(),
  processed_at timestamptz
);

create table if not exists public.vom_shop_reservation_items (
  id uuid primary key default gen_random_uuid(),
  reservation_id uuid not null references public.vom_shop_reservations(id) on delete cascade,
  shop_product_id uuid references public.vom_shop_products(id) on delete set null,
  supplier text not null check (supplier in ('vitaminsandshakes','termeszetes')),
  supplier_product_id text,
  product_name text not null,
  variant text,
  quantity integer not null check (quantity > 0),
  unit_customer_price numeric(12,2) not null,
  customer_currency text not null check (customer_currency in ('HUF','EUR')),
  supplier_unit_price numeric(12,2) not null,
  supplier_currency text not null check (supplier_currency in ('HUF','EUR')),
  eur_huf_rate numeric(12,4),
  settlement_type text not null check (settlement_type in ('purchase','commission')),
  created_at timestamptz not null default now()
);

alter table public.vom_shop_products enable row level security;
alter table public.vom_shop_exchange_rates enable row level security;
alter table public.vom_shop_reservations enable row level security;
alter table public.vom_shop_reservation_items enable row level security;

drop policy if exists "Public can view active shop products" on public.vom_shop_products;
create policy "Public can view active shop products"
  on public.vom_shop_products for select to anon, authenticated using (active = true);

drop policy if exists "Public can view current shop exchange rates" on public.vom_shop_exchange_rates;
create policy "Public can view current shop exchange rates"
  on public.vom_shop_exchange_rates for select to anon, authenticated using (rate_date >= current_date - 2);

-- Anonymous visitors may submit a reservation, but cannot read or alter reservations.
drop policy if exists "Public can create shop reservations" on public.vom_shop_reservations;
create policy "Public can create shop reservations"
  on public.vom_shop_reservations for insert to anon, authenticated
  with check (
    length(trim(customer_name)) between 2 and 160
    and length(trim(customer_email)) between 5 and 254
    and total_amount >= 0
  );

drop policy if exists "Public can add reservation items" on public.vom_shop_reservation_items;
create policy "Public can add reservation items"
  on public.vom_shop_reservation_items for insert to anon, authenticated
  with check (
    quantity between 1 and 100
    and unit_customer_price >= 0
    and supplier_unit_price >= 0
    and exists (
      select 1 from public.vom_shop_reservations r where r.id = reservation_id
    )
  );

-- Authenticated VOM owner receives the same owner-only access as the existing product table.
do $$
declare
  owner_using text;
  owner_check text;
begin
  select coalesce(qual, 'false'), coalesce(with_check, qual, 'false')
    into owner_using, owner_check
  from pg_policies
  where schemaname='public' and tablename='vom_products'
    and policyname='Owner only products'
  limit 1;

  if owner_using is not null then
    execute 'drop policy if exists "Owner manage shop products" on public.vom_shop_products';
    execute format('create policy "Owner manage shop products" on public.vom_shop_products for all to authenticated using (%s) with check (%s)', owner_using, owner_check);
    foreach owner_using in array array['vom_shop_reservations','vom_shop_reservation_items','vom_shop_exchange_rates'] loop
      execute format('drop policy if exists %I on public.%I', 'Owner manage '||owner_using, owner_using);
      execute format('create policy %I on public.%I for all to authenticated using (%s) with check (%s)', 'Owner manage '||owner_using, owner_using, (select qual from pg_policies where schemaname='public' and tablename='vom_products' and policyname='Owner only products'), (select coalesce(with_check,qual) from pg_policies where schemaname='public' and tablename='vom_products' and policyname='Owner only products'));
    end loop;
  end if;
end $$;

grant select on public.vom_shop_products, public.vom_shop_exchange_rates to anon, authenticated;
grant insert on public.vom_shop_reservations, public.vom_shop_reservation_items to anon, authenticated;
grant all on public.vom_shop_products, public.vom_shop_exchange_rates, public.vom_shop_reservations, public.vom_shop_reservation_items to authenticated;
