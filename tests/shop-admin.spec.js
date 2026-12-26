const { test, expect } = require('@playwright/test');

test('standalone shop admin lists a test order and persists a status update', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        window.__standaloneAdminUpdates = [];
        const reservation = {
          id: 'standalone-reservation-1',
          reservation_code: 'VOM-STANDALONE-TEST-001',
          customer_name: 'Teszt Vásárló',
          customer_email: 'standalone-test@example.invalid',
          customer_phone: '+36300000000',
          customer_note: 'Standalone admin teszt',
          status: 'Új',
          total_amount: 4500,
          currency: 'HUF',
          submitted_at: '2026-12-26T10:00:00.000Z',
          user_id: null,
          fulfillment_method: 'delivery',
          delivery_address: '1111 Budapest, Teszt utca 1.',
          vom_shop_reservation_items: [{
            id: 'standalone-item-1', product_name: 'TESZT – C-vitamin 1000 mg',
            variant: '60 tabletta', quantity: 1, unit_customer_price: 4500,
            customer_currency: 'HUF', supplier_unit_price: 3000,
            supplier_currency: 'HUF', settlement_type: 'commission',
            supplier: 'termeszetes', source_url: 'https://example.test/product'
          }]
        };
        window.supabase = { createClient: () => ({
          auth: {
            async getUser() { return { data: { user: { id: 'test-admin', email: 'standalone-test@example.invalid' } }, error: null }; },
            onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
            async signInWithPassword() { return { data: { user: { id: 'test-admin' } }, error: null }; },
            async signOut() { return { error: null }; }
          },
          from(table) {
            const query = { table, operation: 'select', payload: null,
              select() { return this; },
              order() { return this; },
              eq() { return this; },
              update(payload) { this.operation = 'update'; this.payload = payload; return this; },
              then(resolve, reject) {
                if (this.operation === 'update') {
                  window.__standaloneAdminUpdates.push({ table: this.table, payload: this.payload });
                  return Promise.resolve({ data: null, error: null }).then(resolve, reject);
                }
                const data = this.table === 'vom_shop_reservations' ? [reservation] : [];
                return Promise.resolve({ data, error: null }).then(resolve, reject);
              }
            };
            return query;
          }
        }) };
      `
    })
  );

  await page.goto('../shop-admin.html');
  await expect(page.locator('body')).toContainText('TESZT KÖRNYEZET');
  await expect(page.locator('#reservations')).toContainText('VOM-STANDALONE-TEST-001');
  await expect(page.locator('#reservations')).toContainText('1111 Budapest, Teszt utca 1.');
  await expect(page.locator('#reservations')).toContainText('TESZT – C-vitamin 1000 mg');

  const card = page.locator('.reservation').filter({ hasText: 'VOM-STANDALONE-TEST-001' });
  await card.locator('[data-status]').selectOption({ label: 'Megrendelve' });
  await card.locator('[data-save]').click();

  const updates = await page.evaluate(() => window.__standaloneAdminUpdates);
  expect(updates).toHaveLength(1);
  expect(updates[0].table).toBe('vom_shop_reservations');
  expect(updates[0].payload.status).toBe('Megrendelve');
  expect(updates[0].payload.processed_at).toBeTruthy();
});
