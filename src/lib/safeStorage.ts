/** Sicherer Zugriff auf localStorage/sessionStorage (private Modus, volle Quotas). */

export type StorageKind = 'local' | 'session';

function getStorage(kind: StorageKind): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function safeGetItem(kind: StorageKind, key: string): string | null {
  const storage = getStorage(kind);
  if (!storage || !key) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetItem(kind: StorageKind, key: string, value: string): boolean {
  const storage = getStorage(kind);
  if (!storage || !key) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    // Quota voll oder Speicher blockiert: App läuft ohne Persistenz weiter.
    return false;
  }
}

export function safeRemoveItem(kind: StorageKind, key: string): void {
  const storage = getStorage(kind);
  if (!storage || !key) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

export function safeReadJson<T>(
  kind: StorageKind,
  key: string,
  validate?: (value: unknown) => value is T
): T | null {
  const raw = safeGetItem(kind, key);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (validate && !validate(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

export function safeWriteJson(kind: StorageKind, key: string, value: unknown): boolean {
  try {
    return safeSetItem(kind, key, JSON.stringify(value));
  } catch {
    return false;
  }
}

const CLEAR_PREFIXES = [
  'staryak-draft:',
  'staryak-guest-session:',
  'staryak-guest-banner-dismissed:',
  'staryak-support-session',
  'staryak-pending-guest-claim',
  'staryak-onboarding-mode',
];

/**
 * Entfernt lokale Reste eines Kontos (Entwürfe, Gast-Sitzungen, Support-Sitzung,
 * Onboarding-Auswahl) beim Abmelden oder Kontowechsel. Die Supabase-Sitzung
 * selbst verwaltet supabase.auth.
 */
export function clearClientCaches(): void {
  const stores: StorageKind[] = ['local', 'session'];
  for (const kind of stores) {
    const storage = getStorage(kind);
    if (!storage) continue;
    try {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key) keys.push(key);
      }
      for (const key of keys) {
        if (CLEAR_PREFIXES.some((prefix) => key === prefix || key.startsWith(prefix))) {
          try {
            storage.removeItem(key);
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // Speicher nicht lesbar: nichts zu bereinigen.
    }
  }
}

export function draftKey(scope: string, id: string): string {
  return `staryak-draft:${scope}:${id}`;
}
