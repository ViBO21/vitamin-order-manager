-- Keep one canonical owner policy on shop products; the first foundation migration
-- created an equivalent policy before the owner-policy repair migration.
drop policy if exists "Owner manage shop products" on public.vom_shop_products;
