import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Öffentliche Supabase-Client-Werte des StarYak-Chat-Projekts.
 * Der Publishable/Anon-Key ist für den Browser gedacht und wird durch RLS geschützt.
 * Der Service-Role-Key darf niemals im Client oder in einer VITE_*-Variable stehen.
 */
const FALLBACK_URL = 'https://gjrkvmgruhsckqmknuko.supabase.co';
const FALLBACK_KEY = 'sb_publishable_CG2V7vDbhSD06Q8hg1Uxmw_R2uVlQsa';

const envUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const envKey = (
  (import.meta.env.VITE_SUPABASE_ANON_KEY ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as
    | string
    | undefined
)?.trim();

export const supabaseUrl = envUrl || FALLBACK_URL;
export const supabaseKey = envKey || FALLBACK_KEY;

export const isSupabaseConfigured =
  /^https?:\/\//i.test(supabaseUrl) &&
  supabaseKey.length > 20 &&
  !supabaseKey.includes('DEIN_') &&
  !supabaseUrl.includes('DEIN_');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        // E-Mail-Links (Bestätigung, Passwort-Reset) müssen auch in einem anderen
        // Browser/Gerät funktionieren als die Registrierung. Der implizite Flow
        // liefert die Sitzung direkt im URL-Hash, ohne lokalen PKCE-Verifier.
        flowType: 'implicit',
        storageKey: 'staryak-supabase-auth',
      },
      realtime: {
        params: { eventsPerSecond: 8 },
      },
    })
  : null;

export const SITE_URL = 'https://www.staryak.chat';
export const OPERATOR_URL = 'https://sseasum.eu';
export const MOBILE_ROUTE = '/mobile-ansicht-android';
export const MOBILE_ROUTE_IOS = '/mobile-ansicht-ios';
/** Signiertes iOS-Installationsprofil (Web Clip) für StarYak Chat. */
export const IOS_INSTALL_URL =
  'https://webclipapp.com/ota/5e9f6d2a85f19ec3399037b40613350b';

export type MobilePlatform = 'android' | 'ios';

export function mobilePlatformForPath(pathname: string): MobilePlatform | null {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === MOBILE_ROUTE_IOS) return 'ios';
  if (clean === MOBILE_ROUTE) return 'android';
  return null;
}

export function isMobileRoute(pathname: string): boolean {
  return mobilePlatformForPath(pathname) !== null;
}
