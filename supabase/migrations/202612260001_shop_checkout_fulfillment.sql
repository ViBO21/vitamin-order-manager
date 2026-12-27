alter table public.vom_shop_reservations
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists fulfillment_method text not null default 'personal',
  add column if not exists delivery_address text;

alter table public.vom_shop_reservations
  drop constraint if exists vom_shop_reservations_fulfillment_method_check;
alter table public.vom_shop_reservations
  add constraint vom_shop_reservations_fulfillment_method_check
  check (fulfillment_method in ('personal','delivery'));

create or replace function public.submit_vom_shop_reservation(
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_customer_note text,
  p_items jsonb,
  p_fulfillment_method text,
  p_delivery_address text default null
)
returns table(reservation_code text,total_amount numeric,currency text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result record;
begin
  if length(trim(coalesce(p_customer_phone,''))) < 5 then
    raise exception 'Érvénytelen vagy hiányzó telefonszám.';
  end if;
  if p_fulfillment_method not in ('personal','delivery') then
    raise exception 'Érvénytelen átvételi mód.';
  end if;
  if p_fulfillment_method = 'delivery' and length(trim(coalesce(p_delivery_address,''))) < 8 then
    raise exception 'Házhoz szállításhoz add meg a teljes szállítási címet.';
  end if;
  select * into v_result
  from public.submit_vom_shop_reservation(
    p_customer_name,p_customer_email,p_customer_phone,p_customer_note,p_items
  );
  update public.vom_shop_reservations
  set user_id = auth.uid(),
      fulfillment_method = p_fulfillment_method,
      delivery_address = case when p_fulfillment_method='delivery' then nullif(trim(p_delivery_address),'') else null end
  where public.vom_shop_reservations.reservation_code = v_result.reservation_code;
  return query select v_result.reservation_code,v_result.total_amount,v_result.currency;
end;
$$;

revoke all on function public.submit_vom_shop_reservation(text,text,text,text,jsonb,text,text) from public;
grant execute on function public.submit_vom_shop_reservation(text,text,text,text,jsonb,text,text) to anon, authenticated;