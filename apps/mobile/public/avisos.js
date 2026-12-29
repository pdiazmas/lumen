/** Enseña cada aviso del navegador, aunque la pestaña esté cerrada, y al tocarlo abre LUMEN (D-294). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  // Recibir uno sin enseñar nada puede costar el permiso: siempre sale algo.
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
      icon: '/aviso.png',
      data: { href: push.href ?? '/notificaciones' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { href } = event.notification.data;
  const open = async () => {
    const [page] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!page) return self.clients.openWindow(href);
    // La página abierta cambia de pantalla ella misma: recargarla perdería lo que se esté escribiendo.
    page.postMessage({ href });
    return page.focus();
  };
  event.waitUntil(open());
});
