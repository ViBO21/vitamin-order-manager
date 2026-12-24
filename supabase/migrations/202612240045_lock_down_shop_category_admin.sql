-- Restrict taxonomy writes to the same explicit VOM owner used by shop product policies.
drop policy if exists vom_shop_product_categories_owner_manage on public.vom_shop_product_categories;
create policy vom_shop_product_categories_owner_manage
on public.vom_shop_product_categories
for all to authenticated
using (auth.uid() = 'cd094926-ce48-4226-94df-cda80c294910'::uuid)
with check (auth.uid() = 'cd094926-ce48-4226-94df-cda80c294910'::uuid);

create or replace function public.set_vom_shop_product_categories(
  p_product_id uuid,
  p_category_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_count integer;
  valid_count integer;
begin
  if auth.uid() is distinct from 'cd094926-ce48-4226-94df-cda80c294910'::uuid then
    raise exception 'Not authorized';
  end if;

  select count(distinct x) into requested_count
  from unnest(coalesce(p_category_ids, '{}'::uuid[])) as x;

  select count(*) into valid_count
  from public.vom_shop_categories c
  where c.id = any(coalesce(p_category_ids, '{}'::uuid[]))
    and c.active;

  if requested_count = 0 then
    raise exception 'At least one active category is required';
  end if;
  if valid_count <> requested_count then
    raise exception 'One or more selected categories are invalid or inactive';
  end if;
  if not exists (select 1 from public.vom_shop_products p where p.id = p_product_id) then
    raise exception 'Product not found';
  end if;

  delete from public.vom_shop_product_categories
  where product_id = p_product_id;

  insert into public.vom_shop_product_categories(product_id, category_id, assigned_by, confidence)
  select p_product_id, x, 'manual', 1
  from (select distinct unnest(p_category_ids) as x) selected;
end;
$$;

revoke all on function public.set_vom_shop_product_categories(uuid, uuid[]) from public, anon;
grant execute on function public.set_vom_shop_product_categories(uuid, uuid[]) to authenticated;
