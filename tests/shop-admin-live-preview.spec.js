const { test, expect } = require('@playwright/test');

const testEmail = process.env.TEST_EMAIL;
const testPassword = process.env.TEST_PASSWORD;
// The live admin reads real test-account contact details; never save trace, screenshot or video artifacts.
test.use({ screenshot: 'off', trace: 'off', video: 'off' });
const previewUrl = 'https://vitamin-order-manager-shop-preview-q4wzojzp3-adamnemes21-7464.vercel.app';
test('authenticated VOM test account can read an isolated preview order without changing it', async ({ page }) => {
  test.setTimeout(60000);
  test.skip(!testEmail || !testPassword, 'Requires the isolated VOM owner TEST_EMAIL and TEST_PASSWORD GitHub Actions secrets.');

  await page.goto(previewUrl + '/shop-admin.html');
  await expect(page.locator('body')).toContainText('TESZT KÖRNYEZET');

  await page.locator('#adminEmail').fill(testEmail);
  await page.locator('#adminPassword').fill(testPassword);
  await page.locator('#adminLogin').click();
  await expect(page.locator('#loginStatus')).toContainText('Sikeres bejelentkezés.', { timeout: 20000 });
  await expect(page.locator('#authState')).toContainText('Bejelentkezve:');
  await expect(page.locator('#previewLogin')).toBeHidden();
  await expect(page.locator('#logout')).toBeVisible();

  // Keep account and customer contact details out of Playwright failure
  // snapshots/traces while retaining order item and status checks.
  await page.locator('#authState').evaluate(element => { element.textContent = 'Bejelentkezve: tesztfiók'; });
  await page.locator('#adminEmail').fill('');
  await page.locator('#adminPassword').fill('');
  await page.addStyleTag({ content: '#reservations .reservation .head > div:first-child > strong, #reservations .reservation .head > div:first-child .meta { display: none !important; }' });

  await expect(page.locator('#status')).toContainText('rendelés', { timeout: 20000 });
  // This goes to the currently deployed Preview, not the local Playwright server.
  await page.locator('#search').fill('TESZT – Magnézium 375 mg');
  const reservation = page.locator('#reservations .reservation').filter({ hasText: 'TESZT – Magnézium 375 mg' });
  await expect(reservation).toHaveCount(1);
  // Scope assertions to non-personal-data elements; do not dump customer contact
  // details into CI logs when an assertion fails.
  const item = reservation.locator('.item').filter({ hasText: 'TESZT – Magnézium 375 mg' });
  await expect(item).toContainText('90 tabletta');
  const totalText = await reservation.locator('.head > div:nth-child(2) > strong').textContent();
  expect((totalText || '').replace(/[^0-9]/g, '')).toBe('3500');
  await expect(reservation.locator('.head > div:nth-child(2) .meta')).toHaveText('Új');
  await expect(reservation.locator('.meta strong').filter({ hasText: 'Személyes átvétel' })).toBeVisible();

  // Read-only check: deliberately do not touch the status select or save button.
  await expect(reservation.locator('[data-status]')).toHaveValue('Új');
  await expect(reservation.locator('.head > div:nth-child(2) .meta')).toHaveText('Új');
  await expect(reservation.locator('[data-save]')).toBeVisible();
});
