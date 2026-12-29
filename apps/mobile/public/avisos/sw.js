/** Enseña cada aviso, aunque la página esté cerrada, y al tocarlo abre LUMEN (D-287). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  // Uno sin enseñar basta para que el iPhone retire el permiso: siempre sale algo.
  let push = {};
  try {
    push = event.data.json();
  } catch {
    // Sin texto que leer.
  }
  event.waitUntil(
    self.registration.showNotification(push.title ?? 'LUMEN', {
      body: push.body,
      tag: push.group,
      renotify: Boolean(push.group),
      icon: 'icono-180.png',
      data: { href: push.href ?? '/notificaciones' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(`./#${event.notification.data.href.slice(1)}`, self.registration.scope).href;
  const open = async () => {
    const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!page) return self.clients.openWindow(url);
    await page.focus();
    // Una página abierta de antes puede no dejarse mover: entonces, otra.
    return page.navigate(url).catch(() => self.clients.openWindow(url));
  };
  event.waitUntil(open());
});
