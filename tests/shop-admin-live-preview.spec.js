const { test, expect } = require('@playwright/test');

const testEmail = process.env.TEST_EMAIL;
const testPassword = process.env.TEST_PASSWORD;
const previewUrl = 'https://vitamin-order-manager-shop-preview-c1h0pi408-adamnemes21-7464.vercel.app';

test('live isolated Preview admin can read Nemes test reservation without changing it', async ({ page }) => {
  test.setTimeout(60000);
  test.skip(!testEmail || !testPassword, 'Requires the isolated VOM owner TEST_EMAIL and TEST_PASSWORD GitHub Actions secrets.');

  await page.goto(previewUrl + '/shop-admin.html');
  await expect(page.locator('body')).toContainText('TESZT KÖRNYEZET');

  await page.locator('#adminEmail').fill(testEmail);
  await page.locator('#adminPassword').fill(testPassword);
  await page.locator('#adminLogin').click();
  await expect(page.locator('#loginStatus')).toContainText('Sikeres bejelentkezés.', { timeout: 20000 });

  await expect(page.locator('#status')).toContainText('rendelés', { timeout: 20000 });
  await page.locator('#search').fill('VOM-A489B96563');

  const reservation = page.locator('.reservation').filter({ hasText: 'VOM-A489B96563' });
  await expect(reservation).toBeVisible();
  await expect(reservation).toContainText('TESZT – Magnézium 375 mg');
  await expect(reservation).toContainText('90 tabletta');
  await expect(reservation).toContainText('3 500');
  await expect(reservation).toContainText('Új');
  await expect(reservation).toContainText('Személyes átvétel');

  // Read-only check: deliberately do not touch the status select or save button.
  await expect(reservation.locator('[data-save]')).toBeVisible();
});
