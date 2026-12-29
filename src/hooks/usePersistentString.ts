import { useCallback, useEffect, useRef, useState } from 'react';
import { safeGetItem, safeRemoveItem, safeSetItem, type StorageKind } from '../lib/safeStorage';

/**
 * Zustand, der in sessionStorage/localStorage gespiegelt wird.
 * Erhält Formular-Eingaben bei Rotation, Reload, Tab-Wechsel und kurzzeitigem
 * Hintergrund (WebView) – ohne Passwörter zu speichern.
 */
export function usePersistentString(
  key: string | null,
  initial = '',
  kind: StorageKind = 'session'
): [string, (next: string | ((prev: string) => string)) => void, () => void] {
  const [value, setValue] = useState<string>(() => {
    if (!key) return initial;
    const stored = safeGetItem(kind, key);
    return stored === null ? initial : stored;
  });

  const keyRef = useRef(key);
  keyRef.current = key;

  useEffect(() => {
    if (!key) return;
    setValue(safeGetItem(kind, key) ?? initial);
    // Absichtlich nur auf Key-Wechsel reagieren; initial wird beim Mount gelesen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, kind]);

  const set = useCallback(
    (next: string | ((prev: string) => string)) => {
      setValue((prev) => {
        const resolved = typeof next === 'function' ? (next as (p: string) => string)(prev) : next;
        const currentKey = keyRef.current;
        if (currentKey) {
          if (resolved) safeSetItem(kind, currentKey, resolved);
          else safeRemoveItem(kind, currentKey);
        }
        return resolved;
      });
    },
    [kind]
  );

  const clear = useCallback(() => {
    const currentKey = keyRef.current;
    if (currentKey) safeRemoveItem(kind, currentKey);
    setValue('');
  }, [kind]);

  return [value, set, clear];
}
