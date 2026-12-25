const { test, expect } = require('@playwright/test');

const products = [
  {
    id: 'p-vitamin', name: 'C-vitamin 1000 mg', brand: 'Teszt Natur',
    supplier: 'termeszetes', customer_price: 4500, customer_currency: 'HUF',
    image_url: null, variant: null,
    shop_categories: [{ category: { slug: 'vitamins-minerals', name: 'Vitaminok és ásványi anyagok' } }]
  },
  {
    id: 'p-sport', name: 'Whey Protein', brand: 'Fit Brand',
    supplier: 'vitaminsandshakes', customer_price: 19, customer_currency: 'EUR',
    image_url: null, variant: 'Vanília',
    shop_categories: [{ category: { slug: 'sports-supplements', name: 'Sport és táplálékkiegészítők' } }]
  }
];

async function mockShopBackend(page) {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        window.__shopRpcCalls = [];
        window.supabase = { createClient: () => ({
          auth: {
            async getSession() { return { data: { session: null }, error: null }; },
            onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
            async signUp() { return { data: { session: null }, error: null }; },
            async signInWithPassword() { return { data: { session: null }, error: null }; },
            async signOut() { return { error: null }; }
          },
          from(table) {
            const query = {
              select() { return this; }, eq() { return this; }, order() { return this; },
              gte() { return this; }, limit() { return this; },
              // The production catalog loader pages through all active products.
              // Keep the mock chain compatible with Supabase's range() query.
              range() { return this; },
              then(resolve, reject) {
                const data = table === 'vom_shop_categories'
                  ? [
                      { slug: 'vitamins-minerals', name: 'Vitaminok és ásványi anyagok', sort_order: 1 },
                      { slug: 'sports-supplements', name: 'Sport és táplálékkiegészítők', sort_order: 2 }
                    ]
                  : table === 'vom_shop_products'
                    ? window.__shopProducts
                    : [{ mid_rate: 400, rate_date: '2026-12-24' }];
                return Promise.resolve({ data, error: null }).then(resolve, reject);
              }
            };
            return query;
          },
          async rpc(name, args) {
            window.__shopRpcCalls.push({ name, args });
            return { data: { reservation_code: 'VOM-TEST-001', total_amount: 4500 }, error: null };
          }
        }) };
      `.replace('window.__shopProducts', JSON.stringify(products))
    })
  );
}

test('shop loads products and provides category and brand filters without exposing suppliers', async ({ page }) => {
  await mockShopBackend(page);
  await page.goto('../shop.html');

  await expect(page.locator('.card')).toHaveCount(2);
  await expect(page.locator('#category option')).toHaveCount(3);
  await expect(page.locator('#brand option')).toHaveCount(3);
  await expect(page.locator('body')).not.toContainText('termeszetes');
  await expect(page.locator('body')).not.toContainText('vitaminsandshakes');

  await page.locator('#category').selectOption('vitamins-minerals');
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page.locator('.card')).toContainText('C-vitamin 1000 mg');

  await page.locator('#category').selectOption('');
  await page.locator('#brand').selectOption('Fit Brand');
  await expect(page.locator('.card')).toHaveCount(1);
  await expect(page.locator('.card')).toContainText('Whey Protein');

  await page.locator('#brand').selectOption('');
  await page.locator('#headerSearch').fill('c-vitamin');
  await expect(page.locator('#searchSuggestions [data-suggestion-product="p-vitamin"]')).toBeVisible();
  await expect(page.locator('#searchSuggestions')).toContainText('C-vitamin 1000 mg');
});

test('reservation form validates customer details and submits selected product snapshot request', async ({ page }) => {
  await mockShopBackend(page);
  await page.goto('../shop.html');

  await page.locator('[data-add="p-vitamin"]').click();
  await expect(page.locator('#count')).toContainText('1 db');
  await expect(page.locator('#submit')).toBeEnabled();

  await page.locator('#submit').click();
  await expect(page.locator('#message')).toContainText('érvényes nevet és e-mail címet');

  await page.locator('#customerName').fill('Teszt Vásárló');
  await page.locator('#customerEmail').fill('teszt@example.com');
  await page.locator('#customerPhone').fill('+36301234567');
  await page.locator('#customerNote').fill('Automatizált teszt');
  await page.locator('#submit').click();

  await expect(page.locator('#message')).toContainText('VOM-TEST-001');
  const rpcCalls = await page.evaluate(() => window.__shopRpcCalls);
  expect(rpcCalls).toHaveLength(1);
  expect(rpcCalls[0].name).toBe('submit_vom_shop_reservation');
  expect(rpcCalls[0].args.p_customer_name).toBe('Teszt Vásárló');
  expect(rpcCalls[0].args.p_customer_email).toBe('teszt@example.com');
  expect(rpcCalls[0].args.p_items).toEqual([{ product_id: 'p-vitamin', quantity: 1 }]);
  await expect(page.locator('#count')).toBeEmpty();
  await expect(page.locator('#submit')).toBeDisabled();
});
