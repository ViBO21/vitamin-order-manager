const { test, expect } = require('@playwright/test');

test('test environment is clearly marked and login screen loads', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Vitamin Order Manager.*TESZT/);
  await expect(page.getByText('TESZT KÖRNYEZET', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Bejelentkezés' })).toBeVisible();
  await expect(page.locator('#email')).toBeVisible();
  await expect(page.locator('#password')).toBeVisible();
  await expect(page.locator('#login')).toBeEnabled();
});

test('manifest and service worker assets are available', async ({ page, request }) => {
  await page.goto('/');
  const manifest = await request.get('/manifest.json');
  const worker = await request.get('/sw.js');
  const icon = await request.get('/icon.svg');
  expect(manifest.ok()).toBeTruthy();
  expect(worker.ok()).toBeTruthy();
  expect(icon.ok()).toBeTruthy();
  const data = await manifest.json();
  expect(data.name).toContain('TESZT');
});

test('test app points only to the isolated Supabase project', async ({ page }) => {
  await page.goto('/');
  const config = await page.locator('script').allTextContents();
  expect(config.join('\n')).toContain('ocfktmzyriqbgckhnnji.supabase.co');
  expect(config.join('\n')).not.toContain('sygxbenfjjpwubilncat.supabase.co');
});
