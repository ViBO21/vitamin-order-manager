const { test, expect } = require('@playwright/test');

const product = {
  id: 'vns-personal-kit', name: 'Personal Vitamin Kit 30 Days',
  brand: 'Vitamins and Shakes Limited', supplier: 'vitaminsandshakes',
  supplier_product_id: 'PERSONAL-KIT-30', source_url: 'https://vitaminsandshakes.com/products/personal-vitamin-kit-30-days',
  description: [
    '<h2>Product Details</h2><p>This personal vitamin kit is a 30 day supply Included in this package:</p><ul>',
    '<li>All Blend Oil -- 32 oz</li><li>Niacin 100 mg -- 100 capsules</li><li>Niacin 500 mg -- 60 capsules</li>',
    '<li>Niacin 1000 mg -- 75 capsules</li><li>B-50 Complex -- 150 Capsules</li><li>B-1 100 mg -- 50 capsules</li>',
    '<li>B-1 250 mg -- 100 capsules</li><li>C 1000 mg -- 100 capsules</li><li>E-400 IU -- 150 softgels</li>',
    '<li>Evening Primrose Oil 500 mg -- 100 softgels</li><li>Vitamin A&amp;D 10,000 IU/400 IU -- 100 softgels</li>',
    '<li>Multi Minerals -- 200 tablets</li><li>Salt -- 200 tablets</li><li>Potassium 99 mg -- 125 tablets</li>',
    '<li>Plasma Electrolytes -- 4 oz.</li><li>Lecithin Granules -- 16 oz.</li><li>Magnesium Carbonate -- 2.0 oz.</li>',
    '<li>Calcium Gluconate 9% -- 16 oz.</li></ul>',
    '<h2>Ingredients &amp; Allergens</h2><p>All Blend Oil – 32 oz, Niacin 100 mg – 100 capsules, Niacin 500 mg – 60 capsules, Niacin 1000 mg – 75 capsules, B-50 Complex – 150 Capsules, B-1 100 mg – 50 capsules, B-1 250 mg – 100 capsules, C 1000 mg – 100 capsules, E-400 IU – 150 softgels, Evening Primrose Oil 500 mg – 100 softgels, Vitamin A&amp;D 10,000 IU/400 IU – 100 softgels, Multi Minerals – 200 tablets, Salt – 200 tablets, Potassium 99 mg – 125 tablets, Plasma Electrolytes – 4 oz., Lecithin Granules – 16 oz., Magnesium Carbonate – 2.0 oz., Calcium Gluconate 9% – 16 oz.</p>',
    '<h2>How to use</h2><p>Take this product if you follow a specific program under doctor’s instructions.</p>'
  ].join(''),
  image_url: null, image_urls: [], variant: '30 Days',
  customer_price: 245, customer_currency: 'EUR'
};

test('Vitamins & Shakes product page renders all supplier sections as working tabs', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2', route =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: `
      window.supabase = { createClient: () => ({ auth: {
        async getSession(){ return { data: { session: null } }; },
        onAuthStateChange(){ return { data: { subscription: { unsubscribe(){} } } }; },
        async signUp(){ return { data: { session: null }, error: null }; },
        async signInWithPassword(){ return { data: { session: null }, error: null }; },
        async signOut(){ return { error: null }; }
      } }) };
    ` })
  );
  await page.route('https://sygxbenfjjpwubilncat.supabase.co/rest/v1/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    let data = [];
    if (path.endsWith('/vom_shop_products')) data = [product];
    else if (path.endsWith('/vom_shop_product_categories')) data = [];
    else if (path.endsWith('/vom_shop_exchange_rates')) data = [{ mid_rate: 400, rate_date: '2026-12-25' }];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });

  await page.goto('../product.html?id=vns-personal-kit');
  await expect(page.locator('.supplier-detail-tab')).toHaveCount(3);
  await expect(page.locator('.supplier-detail-tab').nth(0)).toHaveText('Product Details');
  await expect(page.locator('.supplier-detail-tab').nth(1)).toHaveText('Ingredients & Allergens');
  await expect(page.locator('.supplier-detail-tab').nth(2)).toHaveText('How to use');

  const details = page.locator('[data-detail-panel="0"]');
  await expect(details).toBeVisible();
  await expect(details).toContainText('Calcium Gluconate 9% -- 16 oz.');
  await expect(details.locator('li')).toHaveCount(18);

  await page.locator('[data-detail-tab="1"]').click();
  await expect(page.locator('[data-detail-panel="1"]')).toBeVisible();
  await expect(page.locator('[data-detail-panel="1"]')).toContainText('Calcium Gluconate 9% – 16 oz.');
  await expect(details).toBeHidden();

  await page.locator('[data-detail-tab="2"]').click();
  await expect(page.locator('[data-detail-panel="2"]')).toBeVisible();
  await expect(page.locator('[data-detail-panel="2"]')).toContainText('doctor’s instructions');
  await expect(page.locator('.description')).not.toContainText('Shipping & Returns');
  await expect(page.locator('.description')).not.toContainText('Get insured');
});
