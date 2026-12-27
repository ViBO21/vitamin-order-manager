const { test, expect } = require('@playwright/test');

const testEmail = process.env.TEST_EMAIL;
const testPassword = process.env.TEST_PASSWORD;

test('real Web Push reaches an isolated CI browser subscription and cleans it up', async ({ browser }) => {
  test.setTimeout(90000);
  test.skip(!testEmail || !testPassword, 'Requires the isolated VOM test owner credentials from GitHub Actions secrets.');
  test.skip(process.env.RUN_REAL_PUSH_E2E !== 'true', 'Actual Web Push runs in a separate headed Chromium test step.');

  const context = await browser.newContext({ permissions: ['notifications'] });
  const page = await context.newPage();
  let endpoint = null;

  try {
    await page.goto('../shop-admin.html');
    const pageOrigin = new URL(page.url()).origin;
    await context.grantPermissions(['notifications'], { origin: pageOrigin });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Browser.grantPermissions', {
      origin: pageOrigin,
      permissions: ['notifications']
    });
    await cdp.send('Browser.setPermission', {
      origin: pageOrigin,
      permission: { name: 'notifications' },
      setting: 'granted'
    });
    await page.reload();
    const permissionState = await page.evaluate(async () => ({
      notification: Notification.permission,
      secure: window.isSecureContext,
      permissionApi: (await navigator.permissions.query({ name: 'notifications' })).state
    }));
    console.log('[REAL PUSH TEST] permission diagnostics:', JSON.stringify({ origin: pageOrigin, ...permissionState }));
    test.skip(
      permissionState.notification !== 'granted',
      'GitHub Actions headless Chromium denies Notification.permission even after Playwright and CDP grants; run this actual-device push test in an interactive browser.'
    );
    await page.locator('#adminEmail').fill(testEmail);
    await page.locator('#adminPassword').fill(testPassword);
    await page.locator('#adminLogin').click();
    await expect(page.locator('#loginStatus')).toContainText('Sikeres bejelentkezés.', { timeout: 15000 });

    await page.locator('#enableTestPush').click();
    const pushStatus = page.locator('#testPushStatus');
    await expect.poll(async () => (await pushStatus.textContent()) || '', {
      timeout: 20000,
      intervals: [250, 500, 1000]
    }).toMatch(/teszt-előfizetése sikeresen mentve|Registration failed - permission denied/);
    const registrationStatus = (await pushStatus.textContent()) || '';
    if (registrationStatus.includes('Registration failed - permission denied')) {
      test.skip(
        true,
        'GitHub Actions Chromium grants Notification permission but its remote PushManager subscription service returns permission denied. Run this actual-device test from the dedicated HTTPS Preview in an interactive browser.'
      );
    }
    await expect(pushStatus).toContainText('teszt-előfizetése sikeresen mentve', { timeout: 20000 });

    endpoint = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager?.getSubscription();
      return subscription?.endpoint ?? null;
    });
    expect(endpoint).toMatch(/^https:\/\//);

    await page.locator('#sendTestPush').click();
    await expect(page.locator('#testPushStatus')).toContainText('Teszt push kézbesítése sikeres', { timeout: 20000 });

    await expect.poll(async () => page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const notifications = await registration?.getNotifications({ tag: 'vom-isolated-test-push' });
      return (notifications || []).map(notification => notification.title);
    }), { timeout: 30000, intervals: [250, 500, 1000] }).toContain('VOM tesztértesítés');
  } finally {
    if (endpoint) {
      // Remove only this run's endpoint from the isolated test project.
      await page.evaluate(async (targetEndpoint) => {
        const client = window.supabase.createClient(
          'https://ocfktmzyriqbgckhnnji.supabase.co',
          'sb_publishable_7hcsXD7WJU2ayhWlfPZF6g_4pqP2NEi'
        );
        await client.functions.invoke('register-push-subscription-test', {
          body: { action: 'unsubscribe', endpoint: targetEndpoint }
        });
        const registration = await navigator.serviceWorker.getRegistration();
        const subscription = await registration?.pushManager?.getSubscription();
        if (subscription?.endpoint === targetEndpoint) await subscription.unsubscribe();
        const notifications = await registration?.getNotifications();
        for (const notification of notifications || []) notification.close();
      }, endpoint).catch(() => {});
    }
    await context.close();
  }
});
