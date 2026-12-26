const { test, expect } = require('@playwright/test');

test('admin lists a webshop order and saves its status using the isolated backend', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        window.__shopAdminUpdates = [];
        const reservation = {
          id: 'reservation-test-1',
          reservation_code: 'VOM-ADMIN-TEST-001',
          customer_name: 'Teszt Vásárló',
          customer_email: 'admin-test@example.invalid',
          customer_phone: '+36300000000',
          fulfillment_method: 'delivery',
          delivery_address: '1111 Budapest, Teszt utca 1.',
          customer_note: 'Automatizált admin teszt',
          submitted_at: '2026-12-26T10:00:00.000Z',
          total_amount: 4500,
          currency: 'HUF',
          status: 'Új'
        };
        window.supabase = { createClient: () => ({
          auth: {
            async getSession() {
              return { data: { session: { user: { id: 'test-admin', email: 'admin-test@example.invalid' } } }, error: null };
            },
            onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
            async signOut() { return { error: null }; }
          },
          from(table) {
            const query = { table, operation: 'select', payload: null, filters: [],
              select() { return this; },
              order() { return this; },
              in(column, value) { this.filters.push([column, value]); return this; },
              eq(column, value) { this.filters.push([column, value]); return this; },
              update(payload) { this.operation = 'update'; this.payload = payload; return this; },
              then(resolve, reject) {
                if (this.operation === 'update') {
                  window.__shopAdminUpdates.push({ table: this.table, payload: this.payload, filters: this.filters });
                  return Promise.resolve({ data: null, error: null }).then(resolve, reject);
                }
                let data = [];
                if (this.table === 'vom_shop_reservations') data = [reservation];
                if (this.table === 'vom_shop_reservation_items') data = [{
                  id: 'reservation-item-test-1', reservation_id: reservation.id,
                  product_name: 'TESZT – C-vitamin 1000 mg', variant: '60 tabletta',
                  quantity: 1, unit_customer_price: 4500, customer_currency: 'HUF',
                  created_at: '2026-12-26T10:00:00.000Z'
                }];
                return Promise.resolve({ data, error: null }).then(resolve, reject);
              }
            };
            return query;
          }
        }) };
      `
    })
  );

  await page.goto('../index.html');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#testEnvironmentBanner')).toContainText('TESZT KÖRNYEZET');
  await page.locator("#mobileMenu").click();
  await page.locator('[data-tab="shopReservations"]').click();
  await expect(page.locator('#shopReservationsList')).toContainText('VOM-ADMIN-TEST-001');
  await expect(page.locator('#shopReservationsList')).toContainText('1111 Budapest, Teszt utca 1.');
  await expect(page.locator('#shopReservationsList')).toContainText('TESZT – C-vitamin 1000 mg');

  const card = page.locator('.shop-reservation[data-id="reservation-test-1"]');
  await card.locator('[data-shop-status]').selectOption('Megrendelve');
  await card.locator('[data-save-shop-status]').click();
  await expect(page.locator('#shopReservationsMessage')).toContainText('Státusz mentve.');

  const updates = await page.evaluate(() => window.__shopAdminUpdates);
  expect(updates).toHaveLength(1);
  expect(updates[0].table).toBe('vom_shop_reservations');
  expect(updates[0].payload.status).toBe('Megrendelve');
  expect(updates[0].payload.processed_at).toBeTruthy();
  expect(updates[0].filters).toContainEqual(['id', 'reservation-test-1']);
});
