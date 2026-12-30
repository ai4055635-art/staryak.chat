import { SITE_URL, supabase } from './supabase';
import { mapDataError } from './errors';
import { withTimeout } from './async';
import { isValidUsername } from './validation';

const STORAGE_KEY = 'staryak-invited-by';

export interface Referrals {
  /** Freunde mit Konto über deinen Link. */
  joined: number;
  /** Davon haben schon eine Nachricht geschrieben. Nur sie zählen für den Rang. */
  active: number;
  friends: { name: string; active: boolean }[];
}

export const inviteUrl = (username: string | null): string =>
  `${SITE_URL}/?register=1${username ? `&von=${encodeURIComponent(username)}` : ''}`;

/** Wer hat eingeladen? Der Link wird gemerkt, falls man sich erst später registriert. */
export function getInvitedBy(): string | null {
  if (typeof window === 'undefined') return null;
  const fromUrl = (new URLSearchParams(window.location.search).get('von') ?? '').trim().toLowerCase();
  try {
    if (isValidUsername(fromUrl)) window.localStorage.setItem(STORAGE_KEY, fromUrl);
    const stored = window.localStorage.getItem(STORAGE_KEY) ?? '';
    return isValidUsername(stored) ? stored : null;
  } catch {
    return isValidUsername(fromUrl) ? fromUrl : null;
  }
}

export function clearInvitedBy(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ohne Speicher gibt es nichts zu löschen.
  }
}

export async function loadReferrals(): Promise<Referrals> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(supabase.rpc('sy_my_referrals'));
  if (error) throw new Error(mapDataError(error, 'Deine Empfehlungen konnten nicht geladen werden.'));
  return data as Referrals;
}
