const { test, expect } = require('@playwright/test');

const syntheticAdminEmail = 'vom-admin@example.invalid';
const syntheticAdminPassword = 'synthetic-only-password';

async function installShopAdminAuthMock(page, { delayInitialSession = false } = {}) {
  // Inject the mock before any page script runs. The remote SDK file is
  // intentionally empty so the page always uses this deterministic mock.
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: '' })
  );
  await page.addInitScript(({ email, password, delayInitialSession }) => {
    window.__shopAdminOrderUpdates = [];
    window.__shopAdminReads = [];
    const order = {
      id: '00000000-0000-4000-8000-000000000001',
      reservation_code: 'VOM-MOCK-ADMIN-001',
      customer_name: 'Teszt Vásárló',
      customer_email: 'order-customer@example.invalid',
      customer_phone: '+36300000000',
      customer_note: 'Automatizált, kizárólag tesztadat',
      status: 'Új',
      total_amount: 3500,
      currency: 'HUF',
      submitted_at: '2026-12-26T23:45:45.940Z',
      processed_at: null,
      user_id: null,
      fulfillment_method: 'personal',
      delivery_address: null,
      vom_shop_reservation_items: [{
        id: 'test-item-489',
        supplier: 'termeszetes',
        source_url: 'https://example.invalid/test-product',
        product_name: 'TESZT – C-vitamin',
        variant: 'Teszt kiszerelés',
        quantity: 1,
        unit_customer_price: 3500,
        customer_currency: 'HUF',
        supplier_unit_price: 3000,
        supplier_currency: 'HUF',
        eur_huf_rate: null,
        settlement_type: 'commission'
      }]
    };
    let currentSession = null;
    const authListeners = [];
    window.__emitShopAdminAuthState = (event, session) => {
      currentSession = session;
      for (const listener of authListeners) listener(event, session);
    };
    window.supabase = { createClient: () => ({
      auth: {
        async getSession() {
          if (delayInitialSession && !window.__initialAuthReadStarted) {
            window.__initialAuthReadStarted = true;
            const staleSession = currentSession;
            return await new Promise(resolve => {
              window.__releaseInitialAuthRead = () => resolve({ data: { session: staleSession }, error: null });
            });
          }
          return { data: { session: currentSession }, error: null };
        },
        onAuthStateChange(callback) {
          authListeners.push(callback);
          if (!delayInitialSession) queueMicrotask(() => callback('INITIAL_SESSION', currentSession));
          return { data: { subscription: { unsubscribe() {} } } };
        },
        async signInWithPassword(credentials) {
          if (credentials.email !== email || credentials.password !== password) {
            return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
          }
          currentSession = { user: { id: 'synthetic-test-admin', email } };
          for (const listener of authListeners) listener('SIGNED_IN', currentSession);
          return { data: { session: currentSession, user: currentSession.user }, error: null };
        },
        async signOut() {
          currentSession = null;
          for (const listener of authListeners) listener('SIGNED_OUT', null);
          return { error: null };
        }
      },
      functions: {
        async invoke() { return { data: { ok: true }, error: null }; }
      },
      from(table) {
        const query = {
          table,
          operation: 'select',
          payload: null,
          select() { return this; },
          order() { return this; },
          eq() { return this; },
          limit() { return this; },
          in() { return this; },
          update(payload) {
            this.operation = 'update';
            this.payload = payload;
            return this;
          },
          then(resolve, reject) {
            if (this.operation === 'update') {
              window.__shopAdminOrderUpdates.push({ table: this.table, payload: this.payload });
              return Promise.resolve({ data: null, error: null }).then(resolve, reject);
            }
            window.__shopAdminReads.push(this.table);
            const data = this.table === 'vom_shop_reservations' ? [order] : [];
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }
        };
        return query;
      }
    }) };
  }, { email: syntheticAdminEmail, password: syntheticAdminPassword, delayInitialSession });
}

test('logged out shop admin hides logout and does not load reservations', async ({ page }) => {
  await installShopAdminAuthMock(page);
  await page.goto('../shop-admin.html');

  await expect(page.locator('#authState')).toContainText('Kijelentkezve');
  await expect(page.locator('#previewLogin')).toBeVisible();
  await expect(page.locator('#adminEmail')).toBeVisible();
  await expect(page.locator('#adminPassword')).toBeVisible();
  await expect(page.locator('#logout')).toBeHidden();
  await expect(page.locator('#reservations')).toContainText('Jelentkezz be');
  await expect(page.locator('#importStatus')).toContainText('csak bejelentkezett');

  const reads = await page.evaluate(() => window.__shopAdminReads);
  expect(reads).toEqual([]);
});

test('a late initial session read cannot overwrite a newer authenticated state', async ({ page }) => {
  await installShopAdminAuthMock(page, { delayInitialSession: true });
  await page.goto('../shop-admin.html');

  await expect.poll(() => page.evaluate(() => window.__initialAuthReadStarted)).toBe(true);
  await expect(page.locator('#authState')).toContainText('Munkamenet ellenőrzése');
  await page.evaluate(() => {
    window.__emitShopAdminAuthState('SIGNED_IN', {
      user: { id: 'synthetic-test-admin', email: 'vom-admin@example.invalid' }
    });
  });
  await expect(page.locator('#authState')).toHaveText('Bejelentkezve: ' + syntheticAdminEmail);
  await expect(page.locator('#previewLogin')).toBeHidden();
  await expect(page.locator('#logout')).toBeVisible();

  await page.evaluate(() => window.__releaseInitialAuthRead());
  await expect(page.locator('#authState')).toHaveText('Bejelentkezve: ' + syntheticAdminEmail);
  await expect(page.locator('#reservations')).toContainText('VOM-MOCK-ADMIN-001');
});

test('successful VOM login loads and searches VOM-MOCK-ADMIN-001 without changing it', async ({ page }) => {
  await installShopAdminAuthMock(page);
  await page.goto('../shop-admin.html');

  await page.locator('#adminEmail').fill(syntheticAdminEmail);
  await page.locator('#adminPassword').fill(syntheticAdminPassword);
  await page.locator('#adminLogin').click();

  await expect(page.locator('#authState')).toHaveText('Bejelentkezve: ' + syntheticAdminEmail);
  await expect(page.locator('#previewLogin')).toBeHidden();
  await expect(page.locator('#logout')).toBeVisible();
  await expect(page.locator('#importStatus')).toContainText('Válassz ki egy CSV-fájlt');
  const order = page.locator('#reservations .reservation').filter({ hasText: 'VOM-MOCK-ADMIN-001' });
  await expect(order).toHaveCount(1);
  await expect(order).toContainText('TESZT – C-vitamin');
  await expect(order.locator('[data-status]')).toHaveValue('Új');

  await page.locator('#search').fill('VOM-MOCK-ADMIN-001');
  await expect(page.locator('#reservations .reservation')).toHaveCount(1);
  await expect(page.locator('#reservations')).toContainText('VOM-MOCK-ADMIN-001');

  const updatesBeforeLogout = await page.evaluate(() => window.__shopAdminOrderUpdates);
  expect(updatesBeforeLogout).toEqual([]);

  await page.locator('#logout').click();
  await expect(page.locator('#authState')).toContainText('Kijelentkezve');
  await expect(page.locator('#logout')).toBeHidden();
  await expect(page.locator('#previewLogin')).toBeVisible();
  await expect(page.locator('#reservations')).not.toContainText('VOM-MOCK-ADMIN-001');

  const allUpdates = await page.evaluate(() => window.__shopAdminOrderUpdates);
  expect(allUpdates).toEqual([]);
});

