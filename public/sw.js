/* StarYak Chat – Service Worker für Push-Benachrichtigungen */
const DEFAULT_ICON = '/staryak-logo.png';
const DEFAULT_BADGE = '/favicon.png';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (err) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'StarYak Chat';
  const options = {
    body: typeof data.body === 'string' ? data.body : '',
    icon: typeof data.icon === 'string' && data.icon ? data.icon : DEFAULT_ICON,
    badge: typeof data.badge === 'string' && data.badge ? data.badge : DEFAULT_BADGE,
    tag: typeof data.tag === 'string' && data.tag ? data.tag : undefined,
    renotify: true,
    data: {
      url: typeof data.url === 'string' && data.url ? data.url : '/',
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

/**
 * In der mobilen Ansicht (/mobile-ansicht-ios bzw. /mobile-ansicht-android) bleiben,
 * damit ein Push-Klick nicht in die Desktop-Ansicht springt.
 */
function targetForClient(clientUrl, target) {
  try {
    const client = new URL(clientUrl);
    const isMobileRoute =
      client.pathname === '/mobile-ansicht-ios' || client.pathname === '/mobile-ansicht-android';
    if (isMobileRoute && client.origin === target.origin) {
      const mobile = new URL(client.pathname, client.origin);
      mobile.search = target.search;
      mobile.hash = target.hash;
      return mobile.href;
    }
  } catch (err) {
    /* Standardziel verwenden */
  }
  return target.href;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  let targetUrl = '/';
  try {
    targetUrl = new URL(typeof data.url === 'string' ? data.url : '/', self.location.origin).href;
  } catch (err) {
    targetUrl = self.location.origin + '/';
  }
  const target = new URL(targetUrl);
  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of allClients) {
        if (client.url.startsWith(self.location.origin)) {
          try {
            await client.focus();
          } catch (err) {
            /* Fokus nicht möglich, dann unten neues Fenster öffnen */
          }
          try {
            if ('navigate' in client) {
              await client.navigate(targetForClient(client.url, target));
              return;
            }
          } catch (err) {
            /* Navigation nicht möglich, dann unten neues Fenster öffnen */
          }
          break;
        }
      }
      await self.clients.openWindow(targetUrl);
    })()
  );
});
