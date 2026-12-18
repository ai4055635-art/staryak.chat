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

async function registerWorker(): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register('/sw.js', { scope: '/' });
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

export async function enablePush(): Promise<PushPermissionState> {
  if (!isPushSupported()) {
    throw new Error('Dieser Browser unterstützt keine Push-Benachrichtigungen.');
  }
  const registration = await registerWorker();
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission;
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await withTimeout(
      registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
      }),
      20000,
      'Der Push-Dienst des Browsers antwortet nicht. Bitte versuche es erneut oder nutze einen aktuellen Chrome-Browser.'
    ));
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
export async function syncPushSubscription(): Promise<void> {
  if (!isPushSupported() || Notification.permission !== 'granted') return;
  try {
    const registration = await registerWorker();
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) await saveSubscription(subscription);
  } catch {
    // Anrufe und Chats funktionieren auch ohne Push.
  }
}
