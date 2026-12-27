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
            async getSession() { return { data: { session: { user: { id: 'test-admin', email: 'standalone-test@example.invalid' } } }, error: null }; },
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


test('shop admin registers a test push subscription and sends only after explicit click', async ({ page }) => {
  await page.addInitScript(() => {
    const subscription = {
      endpoint: 'https://push.example.invalid/test-subscription',
      keys: { p256dh: 'test-p256dh', auth: 'test-auth' },
      options: { applicationServerKey: null },
      toJSON() {
        return { endpoint: this.endpoint, keys: this.keys };
      }
    };
    let activeSubscription = null;
    const registration = {
      pushManager: {
        async getSubscription() { return activeSubscription; },
        async subscribe(options) {
          subscription.options.applicationServerKey = options.applicationServerKey;
          activeSubscription = subscription;
          return subscription;
        }
      }
    };
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { permission: 'default', async requestPermission() { this.permission = 'granted'; return 'granted'; } }
    });
    Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        async register() { return registration; },
        async getRegistration() { return registration; },
        ready: Promise.resolve(registration)
      }
    });
    window.__pushRegistrations = [];
  });

  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        window.__pushInvocations = [];
        window.supabase = { createClient: () => ({
          auth: {
            async getSession() { return { data: { session: { user: { id: '6f46dd26-aa36-4844-a931-fb663ddfac98', email: 'push-test@example.invalid' } } }, error: null }; },
            async getUser() { return { data: { user: { id: '6f46dd26-aa36-4844-a931-fb663ddfac98' } }, error: null }; },
            onAuthStateChange(callback) {
              queueMicrotask(() => callback('SIGNED_IN', { user: { id: '6f46dd26-aa36-4844-a931-fb663ddfac98' } }));
              return { data: { subscription: { unsubscribe() {} } } };
            },
            async signInWithPassword() { return { data: { user: { id: '6f46dd26-aa36-4844-a931-fb663ddfac98' } }, error: null }; },
            async signOut() { return { error: null }; }
          },
          functions: {
            async invoke(name, args) {
              window.__pushInvocations.push({ name, args });
              if (name === 'send-test-web-push') return { data: { ok: true, sent: 1, failed: 0 }, error: null };
              return { data: { ok: true, registered: true }, error: null };
            }
          },
          from(table) {
            const query = {
              table,
              select() { return this; }, order() { return this; }, limit() { return this; },
              eq() { return this; }, in() { return this; },
              update() { return this; },
              then(resolve, reject) { return Promise.resolve({ data: [], error: null }).then(resolve, reject); }
            };
            return query;
          }
        }) };
      `
    })
  );

  await page.goto('../shop-admin.html');
  await expect(page.locator('#testPushPanel')).toContainText('Web Push teszt');
  await expect(page.locator('#enableTestPush')).toBeEnabled();

  // Merely opening the admin must not send a notification.
  expect(await page.evaluate(() => window.__pushInvocations)).toHaveLength(0);

  await page.locator('#enableTestPush').click();
  await expect(page.locator('#testPushStatus')).toContainText('teszt-előfizetése sikeresen mentve');
  await expect(page.locator('#sendTestPush')).toBeEnabled();

  await page.locator('#sendTestPush').click();
  await expect(page.locator('#testPushStatus')).toContainText('Teszt push kézbesítése sikeres erre az eszközre.');

  const invocations = await page.evaluate(() => window.__pushInvocations);
  expect(invocations.map(x => x.name)).toEqual([
    'register-push-subscription-test',
    'send-test-web-push'
  ]);
  expect(invocations[0].args.body.subscription.endpoint).toBe('https://push.example.invalid/test-subscription');
  expect(invocations[1].args.body.endpoint).toBe('https://push.example.invalid/test-subscription');
});
