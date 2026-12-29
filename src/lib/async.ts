/** Request-Timeout-Helfer für langsame Netze und hängende Verbindungen. */

export const DEFAULT_TIMEOUT_MS = 15_000;
export const AUTH_TIMEOUT_MS = 20_000;
export const UPLOAD_TIMEOUT_MS = 60_000;

export class TimeoutError extends Error {
  constructor(message = 'Die Anfrage hat zu lange gedauert.') {
    super(message);
    this.name = 'TimeoutError';
  }
}

export function isTimeoutError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof TimeoutError) return true;
  const e = error as { name?: string; code?: string; message?: string };
  const name = String(e.name || '');
  const code = String(e.code || '');
  const message = String(e.message || '').toLowerCase();
  return (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    code === 'ETIMEDOUT' ||
    code === 'ABORT_ERR' ||
    message.includes('timeout') ||
    message.includes('timed out')
  );
}

/**
 * Bricht ein Promise nach `ms` Millisekunden mit einem TimeoutError ab.
 * Das zugrunde liegende Promise wird nicht verändert; sein Ergebnis wird ignoriert.
 */
export async function withTimeout<T>(
  promise: PromiseLike<T>,
  ms: number = DEFAULT_TIMEOUT_MS,
  message?: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race<T>([
      Promise.resolve(promise),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TimeoutError(message)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Wiederholt eine Aktion einmalig, wenn sie an einem Timeout scheitert. */
export async function withTimeoutRetry<T>(
  action: () => PromiseLike<T>,
  ms: number = DEFAULT_TIMEOUT_MS
): Promise<T> {
  try {
    return await withTimeout(action(), ms);
  } catch (error) {
    if (!isTimeoutError(error)) throw error;
    return withTimeout(action(), ms);
  }
}
