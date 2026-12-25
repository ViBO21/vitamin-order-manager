alter table public.vom_shop_products
  add column if not exists image_urls jsonb not null default '[]'::jsonb;

update public.vom_shop_products
set image_urls = jsonb_build_array(image_url)
where image_url is not null
  and btrim(image_url) <> ''
  and (image_urls is null or image_urls = '[]'::jsonb);

comment on column public.vom_shop_products.image_urls is 'Ordered supplier product image URLs; image_url remains the primary image for compatibility.';
