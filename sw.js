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
    const appClients = open.filter(client => client.url.startsWith(self.location.origin));
    if (appClients.length) {
      if (reminderId) {
        // Küldjük el minden nyitott appablaknak: iOS-en több kliens is
        // lehet, és a matchAll() sorrendje nem garantálja az aktív ablakot.
        for (const client of appClients) {
          client.postMessage({ type: "OPEN_REMINDER", reminderId });
        }
      } else {
        const targetClient = appClients.find(client => client.focused) || appClients[0];
        if ("navigate" in targetClient) await targetClient.navigate(target);
      }
      const targetClient = appClients.find(client => client.focused) || appClients[0];
      if ("focus" in targetClient) await targetClient.focus();
      return;
    }
    if (clients.openWindow) await clients.openWindow(target);
  })());
});
