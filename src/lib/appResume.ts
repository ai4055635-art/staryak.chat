/**
 * Meldet, wenn die App wieder in den Vordergrund kommt oder die Verbindung zurückkehrt.
 * Android-WebViews (z. B. Median.co) können Timer und Sockets im Hintergrund anhalten.
 * Dann müssen Realtime-Verbindungen neu aufgebaut und verpasste Daten nachgeladen werden.
 */
export function onAppResume(callback: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }

  let timer: number | null = null;
  let lastRun = 0;

  const fire = () => {
    if (document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (now - lastRun < 1000) return;
    lastRun = now;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      callback();
    }, 60);
  };

  const onVisibility = () => {
    if (document.visibilityState === 'visible') fire();
  };

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', fire);
  window.addEventListener('pageshow', fire);
  window.addEventListener('focus', fire);

  return () => {
    if (timer !== null) window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', fire);
    window.removeEventListener('pageshow', fire);
    window.removeEventListener('focus', fire);
  };
}

/** Stellt die Realtime-Socket-Verbindung her, falls sie im Hintergrund getrennt wurde. */
export function ensureRealtimeConnected(client: {
  realtime?: { isConnected?: () => boolean; connect?: () => void };
}): void {
  try {
    const realtime = client.realtime;
    if (!realtime) return;
    if (typeof realtime.isConnected === 'function' && realtime.isConnected()) return;
    if (typeof realtime.connect === 'function') realtime.connect();
  } catch {
    // ignore – das erneute Abonnieren versucht den Verbindungsaufbau erneut
  }
}
