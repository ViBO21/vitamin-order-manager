const { test, expect } = require('@playwright/test');

test('standalone admin shows and marks a new supplier product notification as read', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        window.__notificationUpdates = [];
        let notification = {
          id: 'notification-test-1',
          supplier: 'vitaminsandshakes',
          supplier_product_id: 'VOM-TEST-C-001',
          product_name: 'TESZT – C-vitamin 1000 mg',
          source_url: 'https://example.test/products/test-c',
          discovered_at: '2026-12-26T10:00:00.000Z',
          read_at: null
        };
        window.supabase = { createClient: () => ({
          auth: {
            async getUser() { return { data: { user: { id: 'test-admin' } }, error: null }; },
            onAuthStateChange(callback) {
              queueMicrotask(() => callback('SIGNED_IN', { user: { id: 'test-admin' } }));
              return { data: { subscription: { unsubscribe() {} } } };
            },
            async signInWithPassword() { return { data: { user: { id: 'test-admin' } }, error: null }; },
            async signOut() { return { error: null }; }
          },
          from(table) {
            const query = { table, operation: 'select', payload: null,
              select() { return this; }, order() { return this; }, limit() { return this; },
              eq() { return this; },
              update(payload) { this.operation = 'update'; this.payload = payload; return this; },
              then(resolve, reject) {
                if (this.operation === 'update') {
                  window.__notificationUpdates.push({ table: this.table, payload: this.payload });
                  if (this.table === 'vom_shop_product_notifications') notification = { ...notification, ...this.payload };
                  return Promise.resolve({ data: null, error: null }).then(resolve, reject);
                }
                const data = this.table === 'vom_shop_product_notifications' ? [notification] : [];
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
  await expect(page.locator('#productNotifications')).toContainText('TESZT – C-vitamin 1000 mg');
  await expect(page.locator('#productNotificationCount')).toContainText('1 új');
  await page.locator('[data-read-notification="notification-test-1"]').click();
  await expect(page.locator('#productNotifications')).toContainText('Megnézve');
  await expect(page.locator('#productNotifications [data-read-notification]')).toHaveCount(0);
  await expect(page.locator('#productNotificationCount')).toContainText('0 új');

  const updates = await page.evaluate(() => window.__notificationUpdates);
  expect(updates).toHaveLength(1);
  expect(updates[0].table).toBe('vom_shop_product_notifications');
  expect(updates[0].payload.read_at).toBeTruthy();
});
