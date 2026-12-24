alter table public.vom_shop_reservation_items add column if not exists source_url text;

-- Require a recent EUR/HUF rate for public EUR reservations; match the storefront's 2-day visibility window.
create or replace function public.submit_vom_shop_reservation(
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text default null,
  p_customer_note text default null,
  p_items jsonb default '[]'::jsonb
)
returns table(reservation_code text, total_amount numeric, currency text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reservation_id uuid := gen_random_uuid();
  v_code text := 'VOM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  v_total_huf numeric(12,2);
  v_rate numeric(12,4);
  v_item record;
begin
  if length(trim(coalesce(p_customer_name, ''))) not between 2 and 160 then
    raise exception 'Érvénytelen név.';
  end if;
  if length(trim(coalesce(p_customer_email, ''))) not between 5 and 254
     or position('@' in p_customer_email) < 2 then
    raise exception 'Érvénytelen e-mail cím.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 50 then
    raise exception 'A kosár üres vagy túl sok terméket tartalmaz.';
  end if;

  select mid_rate into v_rate
  from public.vom_shop_exchange_rates
  where base_currency = 'EUR' and quote_currency = 'HUF'
    and rate_date between current_date - 2 and current_date
  order by rate_date desc limit 1;

  if exists (
    select 1
    from jsonb_array_elements(p_items) as j(value)
    group by j.value->>'product_id'
    having count(*) > 1
  ) then
    raise exception 'Ugyanaz a termék csak egyszer szerepelhet a kosárban.';
  end if;

  for v_item in
    select (j.value->>'product_id')::uuid as product_id,
           (j.value->>'quantity')::integer as quantity
    from jsonb_array_elements(p_items) as j(value)
  loop
    if v_item.product_id is null or v_item.quantity is null
       or v_item.quantity < 1 or v_item.quantity > 100 then
      raise exception 'Érvénytelen termék vagy mennyiség.';
    end if;
    perform 1 from public.vom_shop_products p
      where p.id = v_item.product_id and p.active = true;
    if not found then raise exception 'A kosár egyik terméke már nem elérhető.'; end if;
  end loop;

  if exists (
    select 1
    from jsonb_array_elements(p_items) j(value)
    join public.vom_shop_products p
      on p.id = (j.value->>'product_id')::uuid
    where p.active = true and p.customer_currency = 'EUR'
  ) and v_rate is null then
    raise exception 'Az aktuális EUR/HUF árfolyam nem érhető el. Kérjük, próbáld később.';
  end if;

  select round(sum(
    p.customer_price * x.quantity *
    case when p.customer_currency = 'EUR' then v_rate else 1 end
  ), 2)
  into v_total_huf
  from jsonb_array_elements(p_items) j(value)
  cross join lateral (
    select (j.value->>'product_id')::uuid as product_id,
           (j.value->>'quantity')::integer as quantity
  ) x
  join public.vom_shop_products p on p.id = x.product_id and p.active = true;

  if v_total_huf is null or v_total_huf < 0 then
    raise exception 'Nem sikerült kiszámítani a foglalás összegét.';
  end if;

  insert into public.vom_shop_reservations
    (id, reservation_code, customer_name, customer_email, customer_phone, customer_note, total_amount, currency)
  values
    (v_reservation_id, v_code, trim(p_customer_name), lower(trim(p_customer_email)),
     nullif(trim(coalesce(p_customer_phone, '')), ''),
     nullif(trim(coalesce(p_customer_note, '')), ''), v_total_huf, 'HUF');

  insert into public.vom_shop_reservation_items
    (reservation_id, shop_product_id, supplier, supplier_product_id, product_name, source_url, variant,
     quantity, unit_customer_price, customer_currency, supplier_unit_price, supplier_currency,
     eur_huf_rate, settlement_type)
  select
    v_reservation_id, p.id, p.supplier, p.supplier_product_id, p.name, p.source_url, p.variant,
    x.quantity, p.customer_price, p.customer_currency, p.supplier_price, p.supplier_currency,
    case when p.customer_currency = 'EUR' then v_rate else null end,
    p.settlement_type
  from jsonb_array_elements(p_items) j(value)
  cross join lateral (
    select (j.value->>'product_id')::uuid as product_id,
           (j.value->>'quantity')::integer as quantity
  ) x
  join public.vom_shop_products p on p.id = x.product_id and p.active = true;

  return query select v_code, v_total_huf, 'HUF'::text;
end;
$$;

revoke all on function public.submit_vom_shop_reservation(text,text,text,text,jsonb) from public;
grant execute on function public.submit_vom_shop_reservation(text,text,text,text,jsonb) to anon, authenticated;
