-- Rebuild automatic shop taxonomy using supplier category first, product name second.
create or replace function public.vom_shop_category_slugs(
 p_name text,p_brand text,p_description text,p_source_category text
) returns text[]
language plpgsql immutable as $$
declare
 n text := lower(coalesce(p_name,''));
 c text := lower(coalesce(p_source_category,''));
 r text[] := '{}';
begin
 -- Supplier category paths are the strongest signal. Ignore generic manufacturer paths.
 if c like 'készülékek >%' or c like 'háztartás >%' then
   if c ~ '(tisztít|mosószer|mosogat|háztartás|fertőtlenít|öblítő|takarít)' then
     r:=array_append(r,'household-cleaning');
   else
     r:=array_append(r,'health-devices');
   end if;
 elsif c like 'natúrkozmetikumok >%' or c like 'kozmetikumok >%' then
   if c ~ '(szappan|kézmosó|dezodor|tusfürdő|fürdés|higiénia|testápol)' then
     r:=array_append(r,'personal-care');
   else
     r:=array_append(r,'natural-cosmetics');
   end if;
 elsif c like 'étrendkiegészítők >%' or c like 'vitaminok >%' or c like 'keto >%' then
   if c ~ '(fehérje|protein|kreatin|sport|edzés|bcaa|aminosav|elektrolit|pre.?workout)' then
     r:=array_append(r,'sports-supplements');
   elsif c ~ '(tea|kávé|coffee|liszt|tészta|olaj|magvak|müzli|granola|élelmiszer|snack|ital)' then
     r:=array_append(r,'food-superfoods');
   else
     r:=array_append(r,'vitamins-minerals');
   end if;
 elsif c <> '' and c not like 'gyártók >%' then
   -- Explicit food and sports paths not covered above.
   if c ~ '(sport|fehérje|protein|kreatin|edzés|bcaa|aminosav|elektrolit)' then
     r:=array_append(r,'sports-supplements');
   elsif c ~ '(élelmiszer|food|tea|kávé|coffee|liszt|tészta|olaj|magvak|müzli|granola|snack)' then
     r:=array_append(r,'food-superfoods');
   elsif c ~ '(tisztít|mosószer|mosogat|háztartás|fertőtlenít|öblítő|takarít)' then
     r:=array_append(r,'household-cleaning');
   elsif c ~ '(kozmet|arckrém|sampon|hajápol|szérum|smink|bőrápol|krém|fogkrém)' then
     r:=array_append(r,'natural-cosmetics');
   elsif c ~ '(készülék|víztisztító|vízszűrő|szűrőbetét|csaptelep|mérő|masszírozó|inhalátor|párásító)' then
     r:=array_append(r,'health-devices');
   end if;
 end if;

 -- Product-name fallback only when source taxonomy did not decide.
 if cardinality(r)=0 then
   if n ~ '(víztisztító|vízszűrő|szűrőbetét|csaptelep|inhalátor|párásító|mérő készülék|masszírozó)' then
     r:=array_append(r,'health-devices');
   elsif n ~ '(mosószer|mosogatószer|tisztítószer|fertőtlenítő|öblítő|vízkőoldó)' then
     r:=array_append(r,'household-cleaning');
   elsif n ~ '(sampon|kondicionáló|hajbalzsam|arckrém|arcszérum|szemránckrém|arctisztító|fényvédő|smink|ajakfény|szempillaspirál|körömlakk|arcmaszk)' then
     r:=array_append(r,'natural-cosmetics');
   elsif n ~ '(szappan|kézmosó|tusfürdő|dezodor|testápoló|intim higiénia)' then
     r:=array_append(r,'personal-care');
   elsif n ~ '(fehérje|protein|kreatin|pre.?workout|bcaa|aminosav|tömegnövelő|edzés előtti|elektrolit)' then
     r:=array_append(r,'sports-supplements');
   elsif n ~ '(tea|kávé|coffee|liszt|tészta|olaj|magvak|müzli|granola|csokoládé|édesítőszer|superfood|szuperélelmiszer|snack)' then
     r:=array_append(r,'food-superfoods');
   elsif n ~ '(vitamin|magnézium|magnesium|cink|zink|omega.?3|probiotikum|probiotic|kollagén|collagen|ásványi anyag|multivitamin|ashwagandha|ginseng|ginzeng|glicin|melatonin)' then
     r:=array_append(r,'vitamins-minerals');
   end if;
 end if;
 if cardinality(r)=0 then r:=array_append(r,'other'); end if;
 return r;
end $$;

-- Rebuild only automatic assignments; manually curated categories remain untouched.
delete from public.vom_shop_product_categories where assigned_by='auto';
insert into public.vom_shop_product_categories(product_id,category_id,assigned_by,confidence)
select p.id,c.id,'auto',0.900
from public.vom_shop_products p
cross join lateral unnest(public.vom_shop_category_slugs(p.name,p.brand,p.description,p.category)) s(slug)
join public.vom_shop_categories c on c.slug=s.slug and c.active
where p.active=true
on conflict(product_id,category_id) do nothing;
