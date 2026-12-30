/* StarYak Chat – Service Worker für Push-Benachrichtigungen */
const ICON = '/push-icon.png';
// Weiß auf durchsichtig: Android färbt das Symbol in der Statusleiste selbst ein.
const BADGE = '/badge.png';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Browser hat die Push-Anmeldung erneuert: neu abonnieren und die App informieren.
self.addEventListener('pushsubscriptionchange', (event) => {
  const VAPID_PUBLIC_KEY =
    'BFuGsYCrk58htrAOKGOlVxphcJFqAUYCSpsqj30zCRyePXfdvixwz5_az7IUuiIyboQnaemriIYZJb8OiUriztI';
  const oldEndpoint = event.oldSubscription ? event.oldSubscription.endpoint : '';
  event.waitUntil(
    (async () => {
      let subscription = event.newSubscription || null;
      if (!subscription && self.registration && self.registration.pushManager) {
        try {
          const padding = '='.repeat((4 - (VAPID_PUBLIC_KEY.length % 4)) % 4);
          const base64 = (VAPID_PUBLIC_KEY + padding).replace(/-/g, '+').replace(/_/g, '/');
          const raw = atob(base64);
          const key = new Uint8Array(raw.length);
          for (let i = 0; i < raw.length; i += 1) key[i] = raw.charCodeAt(i);
          subscription = await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: key,
          });
        } catch (err) {
          subscription = null;
        }
      }
      if (!subscription) return;
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clients) {
        client.postMessage({
          type: 'push-subscription-changed',
          oldEndpoint,
          subscription: subscription.toJSON(),
        });
      }
    })()
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (err) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'StarYak Chat';
  const isIncomingCall = data.type === 'incoming_call';
  // Nachrichten ohne Chat kommen von StarYak selbst, zum Beispiel die Erinnerung an die E-Mail.
  const isNotice = data.type === 'message' && !data.chatId;
  const options = {
    lang: 'de',
    body: typeof data.body === 'string' ? data.body : '',
    icon: ICON,
    badge: BADGE,
    actions: isNotice ? [{ action: 'open', title: 'Jetzt eintragen' }] : [],
    tag: typeof data.tag === 'string' && data.tag ? data.tag : undefined,
    renotify: true,
    silent: false,
    requireInteraction: Boolean(data.requireInteraction) || isIncomingCall || isNotice,
    vibrate: Array.isArray(data.vibrate)
      ? data.vibrate
      : isIncomingCall
        ? [800, 500, 800, 500, 800, 500, 800, 500, 800]
        : undefined,
    data: {
      url: typeof data.url === 'string' && data.url ? data.url : '/',
      type: typeof data.type === 'string' ? data.type : '',
      callId: typeof data.callId === 'string' ? data.callId : null,
      callKind: typeof data.callKind === 'string' ? data.callKind : null,
      chatId: typeof data.chatId === 'string' ? data.chatId : null,
    },
  };
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      if (isIncomingCall) {
        // Offene App-Fenster informieren, damit der Klingelton sofort startet.
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of clients) {
          client.postMessage({
            type: 'incoming-call-push',
            callId: options.data.callId,
            chatId: options.data.chatId,
            callKind: options.data.callKind,
          });
        }
      }
    })()
  );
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
