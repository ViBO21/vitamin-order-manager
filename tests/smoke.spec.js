const { test, expect } = require('@playwright/test');

const testEmail = process.env.TEST_EMAIL;
const testPassword = process.env.TEST_PASSWORD;
const runAuthenticatedE2E = process.env.RUN_AUTHENTICATED_E2E === 'true';

const extractRealizedProfit = (text) => {
  const marker = text.indexOf('Ebből realizált');
  if (marker < 0) return null;
  const amount = text.slice(marker + 'Ebből realizált'.length).match(/\d[\d\s.,]*/u)?.[0];
  return amount ? amount.replace(/\D/g, '') : null;
};

test('test environment is clearly marked and login screen loads', async ({ page }) => {
  await page.goto('./');
  await expect(page).toHaveTitle(/Vitamin Order Manager.*TESZT/);
  await expect(page.getByText('TESZT KÖRNYEZET', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bejelentkezés' })).toBeVisible();
  await expect(page.locator('#email')).toBeVisible();
  await expect(page.locator('#password')).toBeVisible();
  await expect(page.locator('#login')).toBeEnabled();
});

test('manifest and service worker assets are available', async ({ page, request }) => {
  await page.goto('./');
  const manifest = await request.get('manifest.json');
  const worker = await request.get('sw.js');
  const icon = await request.get('icon.svg');
  expect(manifest.ok()).toBeTruthy();
  expect(worker.ok()).toBeTruthy();
  expect(icon.ok()).toBeTruthy();
  const data = await manifest.json();
  expect(data.name).toContain('TESZT');
});

test('test app points only to the isolated Supabase project', async ({ page }) => {
  await page.goto('./');
  const config = await page.locator('script').allTextContents();
  expect(config.join('\n')).toContain('ocfktmzyriqbgckhnnji.supabase.co');
  expect(config.join('\n')).not.toContain('sygxbenfjjpwubilncat.supabase.co');
});

test('test user can sign in and create a complete order bundle', async ({ page }) => {
  test.setTimeout(180000);
  const mark = async (label) => console.log('[E2E CHECKPOINT]', label);
  const openTab = async (name) => {
    const button = page.locator(`[data-tab="${name}"]`);
    if (!(await button.isVisible())) await page.locator('#mobileMenu').click();
    await button.click();
  };
  test.skip(!runAuthenticatedE2E || !testEmail || !testPassword, 'Authenticated legacy VOM E2E is opt-in; the isolated test Supabase endpoint is currently not resolvable in GitHub Actions.');

  const unexpectedAlerts = [];
  const networkDiagnostics = [];
  page.on('requestfailed', request => networkDiagnostics.push({type:'requestfailed',url:request.url(),error:request.failure()?.errorText}));
  page.on('response', response => { if(response.url().includes('supabase.co')) networkDiagnostics.push({type:'response',url:response.url(),status:response.status()}); });
  page.on('pageerror', error => networkDiagnostics.push({type:'pageerror',message:error.message}));
  page.on('console', message => { if(message.type()==='error') networkDiagnostics.push({type:'console',message:message.text()}); });
  page.on('dialog', async dialog => {
    if (dialog.type() === 'confirm') await dialog.accept();
    else { unexpectedAlerts.push(dialog.message()); await dialog.accept(); }
  });

  await mark('open test app');
  await page.goto('./');
  await mark('fill credentials');
  await page.locator('#email').fill(testEmail);
  await page.locator('#password').fill(testPassword);
  await page.locator('#login').click();
  await mark('login clicked');
  await page.waitForTimeout(6000);
  const loginMessage = await page.locator('#authmsg').innerText();
  await mark('login feedback: ' + loginMessage);
  expect(loginMessage, 'Login feedback: ' + loginMessage + ' | Network: ' + JSON.stringify(networkDiagnostics)).toContain('Sikeres bejelentkezés.');
  await expect(page.locator('#app')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#auth')).toBeHidden();
  await mark('app visible after login');

  // Responsive layout audit: every main view must fit without page-level horizontal overflow.
  const responsiveWidths = [390, 768, 1365];
  // The legacy /test/ dashboard does not host webshop reservations; the dedicated shop-admin.html suite covers that separate admin surface.
  const responsiveTabs = ['dashboard', 'orders', 'reorders', 'reminders', 'customers', 'products', 'stats', 'backup'];
  for (const width of responsiveWidths) {
    await page.setViewportSize({ width, height: 900 });
    for (const tab of responsiveTabs) {
      await openTab(tab);
      await expect(page.locator(`#${tab}`)).toBeVisible({ timeout: 10000 });
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        page: document.documentElement.scrollWidth
      }));
      expect(
        dimensions.page,
        `Horizontal overflow on ${tab} at ${width}px: ${JSON.stringify(dimensions)}`
      ).toBeLessThanOrEqual(dimensions.viewport + 1);
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await openTab('backup');
  await mark('responsive layout verified at mobile, tablet and desktop widths across all main views');

  // Exercise backup JSON validation and preview without calling the restore RPC.
  await openTab('backup');
  await expect(page.locator('#backup')).toBeVisible({ timeout: 10000 });
  const restoreChoice = page.locator('#backup [data-backup-choice="restore"]');
  await expect(restoreChoice).toBeVisible({ timeout: 10000 });
  await restoreChoice.click();
  await expect(page.locator('#backupChoiceInfo')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#backupChoiceInfo')).toContainText('Válaszd ki a korábban letöltött JSON-mentést:', { timeout: 10000 });
  await mark('restore panel opened');
  const restoreMarkup = await page.locator('#backupChoiceInfo').innerHTML();
  console.log('[BACKUP RESTORE DOM]', restoreMarkup);
  const restoreFile = page.locator('#backupChoiceInfo input[type="file"]');
  const restoreFileCount = await restoreFile.count();
  if (restoreFileCount !== 1) {
    throw new Error(`Restore file input missing. Found ${restoreFileCount}. Panel DOM: ${restoreMarkup}`);
  }
  const partialBackup = {
    format: 'Vitamin Order Manager backup',
    version: 1,
    created_at: '2026-12-12T10:00:00.000Z',
    tables: { vom_customers: [{ id: '00000000-0000-4000-8000-000000000001' }] }
  };
  await restoreFile.setInputFiles({
    name: 'pw-partial-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(partialBackup))
  });
  await expect(page.locator('#backupChoiceInfo')).toContainText('Mentés előnézete');
  await expect(page.locator('#backupChoiceInfo')).toContainText('Ügyfelek');
  await expect(page.locator('[name="restore-mode"][value="merge"]')).toBeChecked();
  await expect(page.locator('[name="restore-mode"][value="replace"]')).toBeDisabled();
  await expect(page.locator('[data-restore-run]')).toBeDisabled();

  const invalidBackup = {
    format: 'Vitamin Order Manager backup',
    version: 1,
    tables: { unknown_table: [] }
  };
  await restoreFile.setInputFiles({
    name: 'pw-invalid-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(invalidBackup))
  });
  await expect(page.locator('[data-restore-preview]')).toContainText('ismeretlen adattáblát');

  const fullBackup = {
    format: 'Vitamin Order Manager backup',
    version: 1,
    created_at: '2026-12-12T10:00:00.000Z',
    tables: {
      vom_customers: [], vom_products: [], vom_orders: [],
      vom_order_items: [], vom_reminders: [], vom_push_subscriptions: []
    }
  };
  await restoreFile.setInputFiles({
    name: 'pw-full-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fullBackup))
  });
  await expect(page.locator('[name="restore-mode"][value="replace"]')).toBeEnabled();
  await expect(page.locator('[name="restore-mode"][value="merge"]')).toBeChecked();
  await mark('backup restore JSON validation and preview verified');

  // Exercise the real authenticated restore RPC in merge mode using one isolated fixture.
  const restoreTestId = require('crypto').randomUUID();
  const restoreTestName = 'PW RESTORE TEST ' + Date.now();
  const restoreFixture = {
    format: 'Vitamin Order Manager backup',
    version: 1,
    created_at: new Date().toISOString(),
    tables: {
      vom_customers: [{
        id: restoreTestId,
        name: restoreTestName,
        email: null,
        phone: null,
        note: 'Automated restore RPC test fixture',
        created_at: new Date().toISOString()
      }]
    }
  };
  await restoreFile.setInputFiles({
    name: 'pw-restore-merge-test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(restoreFixture))
  });
  await page.locator('[data-restore-confirm]').check();
  await page.locator('[data-restore-run]').click();
  await expect(page.locator('[data-restore-result]')).toContainText('Sikeres visszaállítás', { timeout: 30000 });
  await expect(page.locator('#app')).toBeVisible({ timeout: 30000 });
  await openTab('customers');
  await page.locator('#customerSearch').fill(restoreTestName);
  const restoredFixture = page.locator('#clist .item').filter({ hasText: restoreTestName });
  await expect(restoredFixture).toHaveCount(1, { timeout: 20000 });
  await restoredFixture.locator('[data-del="customers"]').click();
  await expect(page.locator('#clist .item').filter({ hasText: restoreTestName })).toHaveCount(0, { timeout: 20000 });
  await mark('authenticated restore RPC merge verified and isolated fixture cleaned');

  // Safe replace round-trip: export the entire isolated TEST project first, then replace it with that exact backup.
  await openTab('backup');
  const fullExportChoice = page.locator('#backup [data-backup-choice="full"]');
  const fullExportDownloadPromise = page.waitForEvent('download');
  await fullExportChoice.click();
  const fullExportDownload = await fullExportDownloadPromise;
  const fullExportPath = await fullExportDownload.path();
  expect(fullExportPath, 'Full backup export must produce a downloadable JSON file').toBeTruthy();
  await expect(page.locator('#backupChoiceInfo')).toContainText('a hat adattáblából', { timeout: 20000 });
  await mark('full six-table backup exported from isolated test project');

  await page.locator('#backup [data-backup-choice="restore"]').click();
  const replaceFile = page.locator('#backupChoiceInfo input[type="file"]');
  await replaceFile.setInputFiles({
    name: fullExportDownload.suggestedFilename(),
    mimeType: 'application/json',
    buffer: require('fs').readFileSync(fullExportPath)
  });
  await expect(page.locator('[name="restore-mode"][value="replace"]')).toBeEnabled();
  await page.locator('[name="restore-mode"][value="replace"]').check();

  // The UI requires a fresh safety export before enabling confirmation.
  const safetyDownloadPromise = page.waitForEvent('download');
  await page.locator('[data-restore-safety]').click();
  const safetyDownload = await safetyDownloadPromise;
  expect(await safetyDownload.path(), 'Pre-restore safety backup must download').toBeTruthy();
  await expect(page.locator('[data-restore-safety-status]')).toContainText('biztonsági mentés elkészült', { timeout: 20000 });
  await page.locator('[data-restore-confirm]').check();
  await expect(page.locator('[data-restore-run]')).toBeEnabled();

  const replaceNavigation = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.locator('[data-restore-run]').click();
  await expect(page.locator('[data-restore-result]')).toContainText('Sikeres visszaállítás', { timeout: 30000 });
  await replaceNavigation;
  await expect(page.locator('#app')).toBeVisible({ timeout: 30000 });
  await expect(page.locator('#auth')).toBeHidden({ timeout: 30000 });
  await mark('authenticated full replace round-trip verified using identical isolated TEST project backup');

  await openTab('dashboard');
  const profitBeforeTestOrder = await page.locator('#dashProfit').innerText();
  await expect(page.locator('#dashboardProfitGoal')).toContainText('Várható havi profit', { timeout: 30000 });
  await expect(page.locator('#dashboardProfitGoal')).toContainText('Ebből realizált', { timeout: 30000 });
  await expect.poll(async () => extractRealizedProfit(await page.locator('#dashboardProfitGoal').innerText())).not.toBeNull();
  const realizedBeforeTestOrder = extractRealizedProfit(await page.locator('#dashboardProfitGoal').innerText());

  await page.locator('.dashboard-stat-orders').click();
  await mark('orders tab opened');
  await page.locator('#addo').click();
  await mark('new order modal opened');
  await expect(page.locator('#modal')).toBeVisible();
  await page.locator('#orderCustomer').selectOption('__new__');
  await mark('new customer selected');
  const customerName = 'PW TEST Ügyfél ' + Date.now();
  await page.locator('#newCustomerName').fill(customerName);
  const productSelect = page.locator('.order-product-select').first();
  await productSelect.selectOption('__new__');
  await mark('new product selected');
  const productName = 'PW TEST Termék ' + Date.now();
  await page.locator('.new-product-name').first().fill(productName);
  await page.locator('.new-product-new-price').first().fill('12700');
  await page.locator('.new-product-settlement').first().selectOption('commission');
  await page.locator('.new-product-duration').first().fill('30');
  await expect(page.locator('#total')).toHaveValue('12700');
  await mark('order form completed; saving');
  await page.locator('#save').click();
  await expect(page.locator('#modal')).toBeHidden({ timeout: 20000 });
  await mark('modal closed after save');
  await expect(page.locator('#olist')).toContainText(customerName, { timeout: 20000 });
  await expect(page.locator('#olist')).toContainText('12 700 Ft', { timeout: 20000 });
  await mark('new order visible in list');

  // A non-completed order increases forecast profit, but not realized profit.
  await openTab('dashboard');
  await expect(page.locator('#dashProfit')).not.toHaveText(profitBeforeTestOrder);
  const forecastWithPendingOrder = await page.locator('#dashProfit').innerText();
  const realizedWithPendingOrder = extractRealizedProfit(await page.locator('#dashboardProfitGoal').innerText());
  expect(realizedWithPendingOrder).toBe(realizedBeforeTestOrder);
  await openTab('orders');
  await page.locator('.btn-edit[data-edit="orders"]:visible').first().click();
  await expect(page.locator('#modal')).toBeVisible();
  await expect(page.locator('#editOrderProductRows')).toBeVisible();
  await page.locator('.edit-order-product-qty').first().fill('2');
  await expect(page.locator('#total')).toHaveValue('25400');

  // Add a second product line and complete the order to start both reorder cycles.
  await page.locator('#editAddProduct').click();
  const secondLine = page.locator('.edit-order-product-row').last();
  await secondLine.locator('.edit-order-product-select').selectOption('__new__');
  const secondProductName = 'PW TEST Második termék ' + Date.now();
  await secondLine.locator('.edit-new-product-name').fill(secondProductName);
  await secondLine.locator('.edit-new-product-price').fill('6400');
  await secondLine.locator('.edit-new-product-settlement').selectOption('commission');
  await secondLine.locator('.edit-new-product-duration').fill('45');
  await page.locator('#statusTrigger').click();
  await page.locator('.custom-status-option[data-status-value="Teljesítve"]').click();
  await page.locator('#completedAt').fill('2026-12-01');
  await expect(page.locator('#total')).toHaveValue('31800');
  await page.locator('#save').click();
  await expect(page.locator('#modal')).toBeHidden({ timeout: 20000 });
  await expect(page.locator('#olist')).toContainText('31 800 Ft', { timeout: 20000 });
  await mark('multi-product order completed');

  // Reload to recalculate dashboard values from persisted order status.
  await page.reload();
  await expect(page.locator('#app')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#dashboardProfitGoal')).toContainText('Várható havi profit');
  const realizedAfterCompletion = extractRealizedProfit(await page.locator('#dashboardProfitGoal').innerText());
  expect(realizedAfterCompletion).not.toBe(realizedWithPendingOrder);
  await openTab('stats');
  await expect(page.locator('#statsProfitGoal')).toContainText('Várható havi profit');
  await expect(page.locator('#statsProfitGoal')).toContainText('Ebből realizált');
  await expect(page.locator('#statsProfitGoal')).toContainText('Nem teljesített rendelések várható profitja');
  await mark('forecast and realized profit remain separately accounted');

  await page.getByRole('link', { name: 'Vissza az áttekintéshez' }).click();
  await mark('returned to dashboard');
  await page.locator('.dashboard-stat-reminders').click();
  await mark('opened reorder list');

  await page.locator('#reorderFilters').evaluate(el => { el.open = true; });
  await expect(page.locator('#reorderSearch')).toBeVisible();
  await page.locator('#reorderSearch').fill(customerName);
  await expect(page.locator('#reorderList')).toContainText(productName, { timeout: 20000 });
  await expect(page.locator('#reorderList')).toContainText(secondProductName, { timeout: 20000 });
  await expect(page.locator('#reorderList [data-start-order]')).toHaveCount(2);
  await mark('two reorder cycles generated from completed order');

  // Reorder one product and explicitly add the customer's other due product.
  await page.locator('#reorderList [data-start-order]').first().click();
  await expect(page.locator('#modal')).toBeVisible();
  await expect(page.locator('#otherReordersSection')).toBeVisible();
  await page.locator('.other-reorder-choice').check();
  await page.locator('#addOtherReorders').click();
  await expect(page.locator('.order-product-row')).toHaveCount(2);
  await page.locator('#save').click();
  await expect(page.locator('#modal')).toBeHidden({ timeout: 20000 });
  await mark('follow-up order saved with both reorder products');

  // Reload the reorder view from persisted Supabase state before asserting linked cycles.
  await page.reload();
  await expect(page.locator('#app')).toBeVisible({ timeout: 20000 });
  await page.getByRole('link', { name: 'Vissza az áttekintéshez' }).click();
  await page.locator('.dashboard-stat-reminders').click();
  await page.locator('#reorderFilters').evaluate(el => { el.open = true; });
  await expect(page.locator('#reorderSearch')).toBeVisible();
  await page.locator('#reorderSearch').fill(customerName);
  await expect(page.locator('#reorderList')).toContainText('Rendelés rögzítve', { timeout: 20000 });
  await page.locator('#reorderFilters').evaluate(el => { el.open = true; });
  await expect(page.locator('#reorderSearch')).toBeVisible();
  await page.locator('#reorderSearch').fill(customerName);
  await expect(page.locator('#reorderList')).toContainText('Rendelés rögzítve', { timeout: 20000 });
  await expect(page.locator('#reorderList [data-start-order]')).toHaveCount(0);
  await mark('both reorder cycles linked to follow-up order');

  // Deleting the follow-up order must release the previous cycles again.
  await page.getByRole('link', { name: 'Vissza az áttekintéshez' }).click();
  await page.locator('.dashboard-stat-orders').click();
  const testOrders = page.locator('#olist .item').filter({ hasText: customerName });
  await expect(testOrders).toHaveCount(2);
  await testOrders.first().locator('[data-del="orders"]').click();
  await expect(page.locator('#olist .item').filter({ hasText: customerName })).toHaveCount(1, { timeout: 20000 });
  await page.getByRole('link', { name: 'Vissza az áttekintéshez' }).click();
  await page.locator('.dashboard-stat-reminders').click();
  await page.locator('#reorderFilters').evaluate(el => { el.open = true; });
  await expect(page.locator('#reorderSearch')).toBeVisible();
  await page.locator('#reorderSearch').fill(customerName);
  await expect(page.locator('#reorderList [data-start-order]')).toHaveCount(2);
  await mark('deleting follow-up order restored both reorder cycles');

  await page.getByRole('link', { name: 'Vissza az áttekintéshez' }).click();
  await page.locator('#quickrem').click();
  await expect(page.locator('#modal')).toBeVisible();
  await page.locator('#c').selectOption({ label: customerName });
  await page.locator('#prod').fill('PW TEST emlékeztető');
  await page.locator('#date').fill('2030-01-15');
  await page.locator('#note').fill('PW TEST emlékeztető létrehozva');
  await page.locator('#save').click();
  await expect(page.locator('#modal')).toBeHidden({ timeout: 20000 });
  await mark('custom reminder created');

  await openTab('reminders');
  await expect(page.locator('#rlist')).toContainText('PW TEST emlékeztető létrehozva', { timeout: 20000 });
  await page.locator('.btn-edit[data-edit="reminders"]:visible').first().click();
  await expect(page.locator('#modal')).toBeVisible();
  await page.locator('#prod').fill('PW TEST emlékeztető módosítva');
  await page.locator('#date').fill('2030-01-16');
  await page.locator('#note').fill('PW TEST emlékeztető módosítva');
  await page.locator('#save').click();
  await expect(page.locator('#modal')).toBeHidden({ timeout: 20000 });
  await expect(page.locator('#rlist')).toContainText('PW TEST emlékeztető módosítva', { timeout: 20000 });
  await mark('custom reminder edited');

  // Clean up this run's test fixtures so repeated CI runs stay isolated.
  await openTab('dashboard');
  await openTab('orders');
  await page.locator('#orderSearch').fill(customerName);
  const originalTestOrder = page.locator('#olist .item').filter({ hasText: customerName });
  await expect(originalTestOrder).toHaveCount(1);
  await originalTestOrder.locator('[data-del="orders"]').click();
  await expect(page.locator('#olist .item').filter({ hasText: customerName })).toHaveCount(0);

  await openTab('dashboard');
  await openTab('customers');
  await page.locator('#customerSearch').fill(customerName);
  const testCustomer = page.locator('#clist .item').filter({ hasText: customerName });
  await expect(testCustomer).toHaveCount(1);
  await testCustomer.locator('[data-del="customers"]').click();
  await expect(page.locator('#clist .item').filter({ hasText: customerName })).toHaveCount(0);

  await openTab('dashboard');
  await openTab('products');
  for (const testProductName of [productName, secondProductName]) {
    await page.locator('#productSearch').fill(testProductName);
    const testProduct = page.locator('#plist .item').filter({ hasText: testProductName });
    await expect(testProduct).toHaveCount(1);
    await testProduct.locator('[data-del="products"]').click();
    await expect(page.locator('#plist .item').filter({ hasText: testProductName })).toHaveCount(0);
  }
  await mark('all test customers, products, orders and reminders cleaned');
  expect(unexpectedAlerts).toEqual([]);
});
