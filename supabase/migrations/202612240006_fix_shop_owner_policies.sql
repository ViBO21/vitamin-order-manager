-- Recreate shop owner policies from the canonical VOM products policy.
-- Fail explicitly if the source policy is unavailable; do not silently create deny-all policies.
do $$
declare
  owner_using text;
  owner_check text;
  target_table text;
begin
  select qual, coalesce(with_check, qual)
    into owner_using, owner_check
  from pg_policies
  where schemaname='public' and tablename='vom_products'
    and policyname='Owner only products'
  limit 1;

  if owner_using is null then
    raise exception 'Cannot configure webshop owner policies: public.vom_products policy "Owner only products" was not found.';
  end if;

  foreach target_table in array array[
    'vom_shop_products',
    'vom_shop_reservations',
    'vom_shop_reservation_items',
    'vom_shop_exchange_rates'
  ] loop
    execute format('drop policy if exists %I on public.%I', 'Owner manage '||target_table, target_table);
    execute format(
      'create policy %I on public.%I for all to authenticated using (%s) with check (%s)',
      'Owner manage '||target_table, target_table, owner_using, owner_check
    );
  end loop;
end $$;
