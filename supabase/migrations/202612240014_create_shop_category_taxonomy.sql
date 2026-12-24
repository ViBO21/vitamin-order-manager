-- Shared VOM shop taxonomy. Supplier category remains untouched in vom_shop_products.category.
create table if not exists public.vom_shop_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.vom_shop_product_categories (
  product_id uuid not null references public.vom_shop_products(id) on delete cascade,
  category_id uuid not null references public.vom_shop_categories(id) on delete cascade,
  assigned_by text not null default 'auto' check (assigned_by in ('auto','manual')),
  confidence numeric(4,3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(product_id,category_id)
);
create index if not exists vom_shop_product_categories_category_idx on public.vom_shop_product_categories(category_id,product_id);
insert into public.vom_shop_categories(slug,name,sort_order) values
 ('vitamins-minerals','Vitaminok és ásványi anyagok',10),
 ('sports-supplements','Sport és táplálékkiegészítők',20),
 ('food-superfoods','Élelmiszerek és szuperélelmiszerek',30),
 ('natural-cosmetics','Natúrkozmetikumok és szépségápolás',40),
 ('household-cleaning','Háztartás és tisztítószerek',50),
 ('health-devices','Készülékek és otthoni egészség',60),
 ('personal-care','Testápolás és higiénia',70),
 ('other','Egyéb termékek',99)
on conflict(slug) do update set name=excluded.name,sort_order=excluded.sort_order,updated_at=now();

create or replace function public.vom_shop_category_slugs(p_name text,p_brand text,p_description text,p_source_category text)
returns text[] language plpgsql immutable as $$
declare t text := lower(concat_ws(' ',p_name,p_brand,p_description,p_source_category)); r text[] := '{}';
begin
 if t ~ '(vitamin|vitaminok|ásványi|mineral|magnézium|magnesium|cink|zink|d-vitamin|c-vitamin|b-komplex|omega.?3|probiotikum|probiotic|ginseng|ginzeng|kollagén|collagen)' then r:=array_append(r,'vitamins-minerals'); end if;
 if t ~ '(fehérje|protein|kreatin|creatine|edzés|sport|pre.?workout|bcaa|amino|elektrolit|izotóniás|tömegnövelő)' then r:=array_append(r,'sports-supplements'); end if;
 if t ~ '(élelmiszer|food|tea|kávé|coffee|liszt|tészta|olaj|magvak|müzli|granola|édesít|csokoládé|keto|ketogén|szuperélelmiszer|superfood|italpor)' then r:=array_append(r,'food-superfoods'); end if;
 if t ~ '(kozmet|arckrém|sampon|kondicionáló|hajápol|szérum|smink|bőrápol|natúr.?kozmet|krém|fogkrém)' then r:=array_append(r,'natural-cosmetics'); end if;
 if t ~ '(tisztít|mosószer|mosogat|háztartás|fertőtlenít|öblítő|vízkőoldó|takarít)' then r:=array_append(r,'household-cleaning'); end if;
 if t ~ '(készülék|víztisztító|vízszűrő|szűrőbetét|csaptelep|lámpa|mérő|masszírozó|inhalátor|párásító)' then r:=array_append(r,'health-devices'); end if;
 if t ~ '(testápol|dezodor|szappan|tusfürdő|kézkrém|intim|higiénia|borotva)' then r:=array_append(r,'personal-care'); end if;
 if cardinality(r)=0 then r:=array_append(r,'other'); end if;
 return r;
end $$;

create or replace function public.vom_shop_assign_auto_categories()
returns trigger language plpgsql security definer set search_path=public as $$
declare s text;
begin
 delete from public.vom_shop_product_categories where product_id=new.id and assigned_by='auto';
 foreach s in array public.vom_shop_category_slugs(new.name,new.brand,new.description,new.category) loop
  insert into public.vom_shop_product_categories(product_id,category_id,assigned_by,confidence)
  select new.id,c.id,'auto',0.750 from public.vom_shop_categories c where c.slug=s and c.active
  on conflict(product_id,category_id) do update
   set updated_at=now()
   where public.vom_shop_product_categories.assigned_by='auto';
 end loop;
 return new;
end $$;
drop trigger if exists vom_shop_products_auto_categories on public.vom_shop_products;
create trigger vom_shop_products_auto_categories
after insert or update of name,brand,description,category on public.vom_shop_products
for each row execute function public.vom_shop_assign_auto_categories();

alter table public.vom_shop_categories enable row level security;
alter table public.vom_shop_product_categories enable row level security;
drop policy if exists vom_shop_categories_public_read on public.vom_shop_categories;
create policy vom_shop_categories_public_read on public.vom_shop_categories for select to anon,authenticated using(active);
drop policy if exists vom_shop_product_categories_public_read on public.vom_shop_product_categories;
create policy vom_shop_product_categories_public_read on public.vom_shop_product_categories for select to anon,authenticated
using(exists(select 1 from public.vom_shop_products p where p.id=product_id and p.active=true));
drop policy if exists vom_shop_product_categories_owner_manage on public.vom_shop_product_categories;
create policy vom_shop_product_categories_owner_manage on public.vom_shop_product_categories for all to authenticated
using(exists(select 1 from public.vom_products)) with check(exists(select 1 from public.vom_products));
grant select on public.vom_shop_categories,public.vom_shop_product_categories to anon,authenticated;
grant insert,update,delete on public.vom_shop_product_categories to authenticated;

-- Backfill every existing product without overwriting manual assignments.
insert into public.vom_shop_product_categories(product_id,category_id,assigned_by,confidence)
select p.id,c.id,'auto',0.750
from public.vom_shop_products p
cross join lateral unnest(public.vom_shop_category_slugs(p.name,p.brand,p.description,p.category)) s(slug)
join public.vom_shop_categories c on c.slug=s.slug and c.active
on conflict(product_id,category_id) do nothing;
