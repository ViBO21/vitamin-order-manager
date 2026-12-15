self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) {
    data = { body: event.data ? event.data.text() : "Új vitaminos emlékeztetőd érkezett." };
  }
  event.waitUntil(self.registration.showNotification(data.title || "Vitamin Order Manager", {
    body: data.body || "Egy újrarendelés esedékessé vált.",
    icon: "./icon.svg", badge: "./icon.svg",
    data: { url: data.url || "./" }, tag: data.tag || "vom-reminder", renotify: false
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "./", self.location.origin).href;
  event.waitUntil((async () => {
    const open = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const reminderId = new URL(target).searchParams.get("reminder");
    for (const client of open) {
      if (client.url.startsWith(self.location.origin) && "focus" in client) {
        if (reminderId) {
          client.postMessage({ type: "OPEN_REMINDER", reminderId });
        } else if ("navigate" in client) {
          await client.navigate(target);
        }
        await client.focus();
        return;
      }
    }
    if (clients.openWindow) await clients.openWindow(target);
  })());
});
