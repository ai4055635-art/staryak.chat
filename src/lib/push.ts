import { supabase } from './supabase';

// Öffentlicher VAPID-Schlüssel (darf im Browser stehen; der private Schlüssel liegt nur in Supabase).
export const VAPID_PUBLIC_KEY =
  'BFuGsYCrk58htrAOKGOlVxphcJFqAUYCSpsqj30zCRyePXfdvixwz5_az7IUuiIyboQnaemriIYZJb8OiUriztI';

export type PushPermissionState = NotificationPermission | 'unsupported';

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getPushPermission(): PushPermissionState {
  if (!isPushSupported()) return 'unsupported';
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

// Native Median-App-Brücke (OneSignal) für Push im Hintergrund in der Android-/iOS-App.
interface MedianOneSignal {
  login?: (externalId: string) => Promise<unknown> | unknown;
  logout?: () => Promise<unknown> | unknown;
  register?: () => Promise<unknown> | unknown;
}

interface MedianBridge {
  onesignal?: MedianOneSignal;
  onReady?: (callback: () => void) => void;
}

function getMedianWindow(): (Window & { Median?: MedianBridge; median?: MedianBridge }) | null {
  if (typeof window === 'undefined') return null;
  return window as Window & { Median?: MedianBridge; median?: MedianBridge };
}

function getMedianBridge(): MedianBridge | null {
  const win = getMedianWindow();
  if (!win) return null;
  return win.Median ?? win.median ?? null;
}

function getMedianOneSignal(): MedianOneSignal | null {
  const win = getMedianWindow();
  const bridge = getMedianBridge();
  return bridge?.onesignal ?? win?.median?.onesignal ?? null;
}

/** True, wenn die App in der nativen Median-App mit OneSignal-Plugin läuft. */
export function isNativePushAvailable(): boolean {
  return Boolean(getMedianOneSignal()?.login || getMedianOneSignal()?.register);
}

async function waitForMedianBridge(): Promise<MedianBridge | null> {
  if (typeof window === 'undefined') return null;
  const win = getMedianWindow();
  if (!win) return null;
  const already = getMedianBridge();
  if (!already) return null;
  if (typeof already.onReady === 'function') {
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      try {
        already.onReady?.(done);
      } catch {
        done();
      }
      window.setTimeout(done, 2000);
    });
  }
  return getMedianBridge();
}

/** Meldet den Nutzer in der nativen App für Hintergrund-Push an (OneSignal-Bridge). */
export async function registerNativePush(userId: string): Promise<boolean> {
  if (!userId) return false;
  const bridge = await waitForMedianBridge();
  const os = getMedianOneSignal() ?? bridge?.onesignal ?? null;
  if (!os?.login && !os?.register) return false;
  try {
    if (os.login) await os.login(userId);
    if (os.register) await os.register();
    return true;
  } catch {
    // Web-Push bleibt als Rückfallebene verfügbar.
    return false;
  }
}

export async function unregisterNativePush(): Promise<void> {
  const os = getMedianOneSignal();
  if (!os?.logout) return;
  try {
    await os.logout();
  } catch {
    // Abmelden soll auch ohne native Brücke klappen.
  }
}

async function registerWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  try {
    await navigator.serviceWorker.ready;
  } catch {
    // Ältere Browser liefern ready nicht zuverlässig; Anmeldung funktioniert trotzdem.
  }
  attachSubscriptionChangeListener();
  return registration;
}

let subscriptionListenerAttached = false;

function attachSubscriptionChangeListener(): void {
  if (subscriptionListenerAttached || !('serviceWorker' in navigator)) return;
  subscriptionListenerAttached = true;
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data as
      | { type?: string; subscription?: { endpoint?: string; keys?: Record<string, string> } }
      | null;
    if (!data || data.type !== 'push-subscription-changed' || !data.subscription?.endpoint) return;
    const keys = data.subscription.keys ?? {};
    if (!keys.p256dh || !keys.auth) return;
    void supabase
      ?.rpc('sy_save_push_subscription', {
        p_endpoint: data.subscription.endpoint,
        p_p256dh: keys.p256dh,
        p_auth: keys.auth,
        p_user_agent: navigator.userAgent.slice(0, 300),
      })
      .then(() => undefined, () => undefined);
  });
}

async function saveSubscription(subscription: PushSubscription): Promise<void> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh ?? '';
  const auth = json.keys?.auth ?? '';
  if (!subscription.endpoint || !p256dh || !auth) {
    throw new Error('Der Browser hat keine gültigen Push-Schlüssel geliefert.');
  }
  const { error } = await supabase.rpc('sy_save_push_subscription', {
    p_endpoint: subscription.endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_user_agent: navigator.userAgent.slice(0, 300),
  });
  if (error) {
    throw new Error(
      (error.message || '').trim() || 'Push-Anmeldung konnte nicht gespeichert werden.'
    );
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

async function getOrCreateSubscription(
  registration: ServiceWorkerRegistration
): Promise<PushSubscription> {
  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;
  return withTimeout(
    registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
    }),
    20000,
    'Der Push-Dienst des Browsers antwortet nicht. Bitte versuche es erneut oder nutze einen aktuellen Chrome-Browser.'
  );
}

export async function enablePush(): Promise<PushPermissionState> {
  if (!isPushSupported()) {
    throw new Error('Dieser Browser unterstützt keine Push-Benachrichtigungen.');
  }
  const registration = await registerWorker();
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission;
  const subscription = await getOrCreateSubscription(registration);
  await saveSubscription(subscription);
  return permission;
}

export async function disablePush(): Promise<void> {
  if (!isPushSupported()) return;
  let registration: ServiceWorkerRegistration | null = null;
  try {
    registration = (await navigator.serviceWorker.getRegistration('/')) ?? null;
  } catch {
    registration = null;
  }
  const subscription = registration ? await registration.pushManager.getSubscription() : null;
  const endpoint = subscription?.endpoint ?? null;
  if (subscription) {
    try {
      await subscription.unsubscribe();
    } catch {
      // Anmeldung war schon entfernt
    }
  }
  if (endpoint && supabase) {
    try {
      await supabase.rpc('sy_delete_push_subscription', { p_endpoint: endpoint });
    } catch {
      // Server-Eintrag wird beim nächsten Abmelden erneut entfernt
    }
  }
}

export async function isPushEnabled(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') return false;
  if (!('serviceWorker' in navigator)) return false;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) return false;
    const subscription = await registration.pushManager.getSubscription();
    return Boolean(subscription);
  } catch {
    return false;
  }
}

// Bei jedem App-Start die vorhandene Browser-Anmeldung mit Supabase abgleichen.
// Fehlt die Anmeldung trotz erteilter Erlaubnis, wird sie neu erstellt.
export async function syncPushSubscription(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') return false;
  try {
    const registration = await registerWorker();
    const subscription = await getOrCreateSubscription(registration);
    await saveSubscription(subscription);
    return true;
  } catch {
    // Anrufe und Chats funktionieren auch ohne Push.
    return false;
  }
}

/** Schließt die Klingel-Benachrichtigung eines Anrufs (z. B. nach Annehmen oder Ablehnen). */
export async function closeCallNotification(callId?: string | null): Promise<void> {
  if (!callId || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    if (!registration) return;
    const notifications = await registration.getNotifications({ tag: `call-${callId}` });
    notifications.forEach((notification) => notification.close());
  } catch {
    // Benachrichtigung ist optional.
  }
}

let promptInFlight: Promise<void> | null = null;
let promptDoneForUser: string | null = null;

/**
 * Fragt direkt nach Login/Registrierung einmal automatisch nach Push-Berechtigung.
 * In der nativen App wird stattdessen die OneSignal-Brücke registriert.
 */
export async function promptPushAfterLogin(): Promise<void> {
  if (promptInFlight) return promptInFlight;
  promptInFlight = (async () => {
    let userId = '';
    try {
      const { data } = (await supabase?.auth.getSession()) ?? { data: { session: null } };
      userId = data.session?.user?.id ?? '';
    } catch {
      userId = '';
    }
    if (!userId || promptDoneForUser === userId) return;
    promptDoneForUser = userId;

    // Native App (Median): Background-Push über OneSignal registrieren.
    void registerNativePush(userId);

    if (!isPushSupported()) return;
    if (Notification.permission === 'granted') {
      await syncPushSubscription();
      return;
    }
    if (Notification.permission !== 'default') return;

    // Pro Tab nur einmal automatisch fragen; danach bleibt der Schalter im Profil.
    try {
      const key = `staryak-push-auto-${userId}`;
      if (window.sessionStorage.getItem(key) === '1') return;
      window.sessionStorage.setItem(key, '1');
    } catch {
      // sessionStorage kann in WebViews gesperrt sein.
    }

    try {
      await enablePush();
    } catch {
      // Der manuelle Schalter im Profil bleibt verfügbar.
    }
  })().finally(() => {
    promptInFlight = null;
  });
  return promptInFlight;
}
