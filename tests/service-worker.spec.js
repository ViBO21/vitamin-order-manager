const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadNotificationClickHandler(clientWindows) {
  const handlers = {};
  const openedUrls = [];
  const clientsApi = {
    matchAll: async () => clientWindows,
    openWindow: async url => { openedUrls.push(url); return null; }
  };
  const sandbox = {
    self: {
      location: { origin: 'https://vibo21.github.io' },
      addEventListener: (name, handler) => { handlers[name] = handler; }
    },
    clients: clientsApi,
    URL,
    console
  };
  const source = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
  vm.runInNewContext(source, sandbox, { filename: 'sw.js' });
  return { handler: handlers.notificationclick, openedUrls };
}

test('push click sends the requested reminder to every open app window', async () => {
  const messagesA = [];
  const messagesB = [];
  let focusedA = 0;
  let focusedB = 0;
  const clients = [
    {
      url: 'https://vibo21.github.io/vitamin-order-manager/',
      focused: false,
      postMessage: message => messagesA.push(message),
      focus: async () => { focusedA++; }
    },
    {
      url: 'https://vibo21.github.io/vitamin-order-manager/#reminders',
      focused: true,
      postMessage: message => messagesB.push(message),
      focus: async () => { focusedB++; }
    },
    {
      url: 'https://example.com/another-app',
      focused: false,
      postMessage: () => { throw new Error('Unrelated origin must not receive reminder messages'); },
      focus: async () => { throw new Error('Unrelated origin must not be focused'); }
    }
  ];
  const { handler, openedUrls } = loadNotificationClickHandler(clients);
  let closed = 0;
  let waitUntilPromise;
  handler({
    notification: {
      data: { url: 'https://vibo21.github.io/vitamin-order-manager/?reminder=reminder-123' },
      close: () => { closed++; }
    },
    waitUntil: promise => { waitUntilPromise = promise; }
  });
  await waitUntilPromise;

  const expected = { type: 'OPEN_REMINDER', reminderId: 'reminder-123' };
  expect(messagesA).toEqual([expected]);
  expect(messagesB).toEqual([expected]);
  expect(closed).toBe(1);
  expect(focusedA).toBe(0);
  expect(focusedB).toBe(1);
  expect(openedUrls).toEqual([]);
});

test('push click opens the reminder URL when no app window is open', async () => {
  const { handler, openedUrls } = loadNotificationClickHandler([]);
  let waitUntilPromise;
  handler({
    notification: {
      data: { url: 'https://vibo21.github.io/vitamin-order-manager/?reminder=reminder-456' },
      close: () => {}
    },
    waitUntil: promise => { waitUntilPromise = promise; }
  });
  await waitUntilPromise;
  expect(openedUrls).toEqual([
    'https://vibo21.github.io/vitamin-order-manager/?reminder=reminder-456'
  ]);
});
