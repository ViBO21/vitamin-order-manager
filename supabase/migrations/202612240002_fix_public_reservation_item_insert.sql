-- Allow anonymous reservation-item inserts; the FK to the unguessable reservation UUID
-- guarantees a valid parent, while RLS still denies public reads and updates.
drop policy if exists "Public can add reservation items" on public.vom_shop_reservation_items;
create policy "Public can add reservation items"
  on public.vom_shop_reservation_items for insert to anon, authenticated
  with check (
    quantity between 1 and 100
    and unit_customer_price >= 0
    and supplier_unit_price >= 0
  );
