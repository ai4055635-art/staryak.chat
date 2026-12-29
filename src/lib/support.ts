import { supabase } from './supabase';
import { mapDataError } from './errors';
import { DEFAULT_TIMEOUT_MS, withTimeout } from './async';

export interface SupportPinResult {
  pin: string;
  expiresAt: string;
}

export interface SupportLastAccess {
  staff_email: string;
  started_at: string;
  ended_at: string | null;
  action: string;
}

export interface SupportStatus {
  activePinExpiresAt: string | null;
  activeSessionExpiresAt: string | null;
  lastAccess: SupportLastAccess | null;
}

export interface SupportTarget {
  id: string;
  display_name: string;
  username: string;
  about: string;
  avatar_url: string | null;
  account_mode: string | null;
  created_at: string;
  email: string;
  phone: string | null;
  show_last_seen: boolean;
  read_receipts: boolean;
  notifications_enabled: boolean;
  blocked: boolean;
  room_count: number;
}

export type SupportAction = 'block' | 'unblock' | 'change_email' | 'change_password' | 'update_profile';

export interface SupportOtpResult {
  sentTo: string;
  expiresAt: string | null;
}

export interface AdminStaffAccount {
  userId: string;
  email: string;
  displayName: string;
  username: string;
  role: string;
  blocked: boolean;
  createdAt: string;
}

export interface SupportSessionInfo {
  sessionId: string;
  active: boolean;
  expiresAt: string;
  staffEmail: string;
  target: SupportTarget;
}

const SUPPORT_SESSION_KEY = 'staryak-support-session';

function asObject<T>(data: unknown): T | null {
  if (!data) return null;
  if (Array.isArray(data)) return (data[0] as T) ?? null;
  return data as T;
}

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

export function loadStoredSupportSessionId(): string | null {
  if (!isBrowser()) return null;
  try {
    return window.sessionStorage.getItem(SUPPORT_SESSION_KEY);
  } catch {
    return null;
  }
}

export function storeSupportSessionId(sessionId: string): void {
  if (!isBrowser()) return;
  try {
    window.sessionStorage.setItem(SUPPORT_SESSION_KEY, sessionId);
  } catch {
    // ignore
  }
}

export function clearStoredSupportSessionId(): void {
  if (!isBrowser()) return;
  try {
    window.sessionStorage.removeItem(SUPPORT_SESSION_KEY);
  } catch {
    // ignore
  }
}

export async function getMyStaffRole(): Promise<string | null> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(supabase.rpc('sy_my_staff_role'), DEFAULT_TIMEOUT_MS);
  if (error) throw new Error(mapDataError(error, 'Rolle konnte nicht geprüft werden.'));
  return typeof data === 'string' && data ? data : null;
}

export async function createSupportPin(): Promise<SupportPinResult> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(supabase.rpc('sy_create_support_pin'), DEFAULT_TIMEOUT_MS);
  if (error) throw new Error(mapDataError(error, 'Support-PIN konnte nicht erstellt werden.'));
  const obj = asObject<{ pin: string; expires_at: string }>(data);
  if (!obj?.pin) throw new Error('Support-PIN konnte nicht erstellt werden.');
  return { pin: String(obj.pin), expiresAt: String(obj.expires_at) };
}

export async function revokeSupportAccess(): Promise<void> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { error } = await withTimeout(supabase.rpc('sy_revoke_support_access'), DEFAULT_TIMEOUT_MS);
  if (error) throw new Error(mapDataError(error, 'Support-Zugriff konnte nicht widerrufen werden.'));
}

export async function getSupportStatus(): Promise<SupportStatus> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(supabase.rpc('sy_get_support_status'), DEFAULT_TIMEOUT_MS);
  if (error) throw new Error(mapDataError(error, 'Support-Status konnte nicht geladen werden.'));
  const obj = asObject<{
    active_pin_expires_at: string | null;
    active_session_expires_at: string | null;
    last_access: SupportLastAccess | null;
  }>(data);
  return {
    activePinExpiresAt: obj?.active_pin_expires_at ? String(obj.active_pin_expires_at) : null,
    activeSessionExpiresAt: obj?.active_session_expires_at
      ? String(obj.active_session_expires_at)
      : null,
    lastAccess: obj?.last_access
      ? {
          staff_email: String(obj.last_access.staff_email || ''),
          started_at: String(obj.last_access.started_at || ''),
          ended_at: obj.last_access.ended_at ? String(obj.last_access.ended_at) : null,
          action: String(obj.last_access.action || ''),
        }
      : null,
  };
}

function normalizeSession(data: unknown): SupportSessionInfo | null {
  const obj = asObject<{
    session_id: string;
    active: boolean;
    expires_at: string;
    staff_email: string;
    target: Partial<SupportTarget>;
  }>(data);
  if (!obj?.session_id) return null;
  const t = obj.target ?? {};
  return {
    sessionId: String(obj.session_id),
    active: Boolean(obj.active),
    expiresAt: String(obj.expires_at || ''),
    staffEmail: String(obj.staff_email || ''),
    target: {
      id: String(t.id || ''),
      display_name: String(t.display_name || ''),
      username: String(t.username || ''),
      about: String(t.about || ''),
      avatar_url: t.avatar_url ? String(t.avatar_url) : null,
      account_mode: t.account_mode ? String(t.account_mode) : null,
      created_at: String(t.created_at || ''),
      email: String(t.email || ''),
      phone: t.phone ? String(t.phone) : null,
      show_last_seen: t.show_last_seen !== false,
      read_receipts: t.read_receipts !== false,
      notifications_enabled: t.notifications_enabled !== false,
      blocked: Boolean(t.blocked),
      room_count: Number(t.room_count ?? 0),
    },
  };
}

export async function redeemSupportPin(
  email: string,
  pin: string
): Promise<SupportSessionInfo> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_redeem_support_pin', {
      p_email: email.trim().toLowerCase(),
      p_pin: pin.trim(),
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Support-Zugriff konnte nicht gestartet werden.'));
  const session = normalizeSession(data);
  if (!session) throw new Error('Support-Zugriff konnte nicht gestartet werden.');
  return session;
}

export async function getSupportSession(sessionId: string): Promise<SupportSessionInfo> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_get_support_session', {
      p_session_id: sessionId,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Support-Sitzung konnte nicht geladen werden.'));
  const session = normalizeSession(data);
  if (!session) throw new Error('Support-Sitzung konnte nicht geladen werden.');
  return session;
}

export async function endSupportSession(sessionId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { error } = await withTimeout(
    supabase.rpc('sy_end_support_session', {
      p_session_id: sessionId,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Support-Sitzung konnte nicht beendet werden.'));
}

// Sicherheitscode an die E-Mail des betroffenen Kontos senden (nur Support-Portal).
export async function requestSupportOtp(sessionId: string): Promise<SupportOtpResult> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const result = await withTimeout(
    supabase.functions.invoke('support-otp', { body: { sessionId } }),
    DEFAULT_TIMEOUT_MS
  );
  const data = result.data as
    | { ok?: boolean; sentTo?: string; expiresAt?: string | null; error?: string }
    | null;
  if (result.error) {
    let message = 'Sicherheitscode konnte nicht gesendet werden.';
    const context = (result.error as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      try {
        const body = (await context.json()) as { error?: string };
        if (body?.error) message = body.error;
      } catch {
        // ignore
      }
    }
    throw new Error(message);
  }
  if (!data?.ok || !data.sentTo) {
    throw new Error(data?.error || 'Sicherheitscode konnte nicht gesendet werden.');
  }
  return { sentTo: data.sentTo, expiresAt: data.expiresAt || null };
}

// Aktion erst mit gültigem E-Mail-Code ausführen.
export async function applySupportAction(
  sessionId: string,
  otp: string,
  action: SupportAction,
  payload: Record<string, unknown> = {}
): Promise<SupportTarget> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_support_apply', {
      p_session_id: sessionId,
      p_otp: otp.trim(),
      p_action: action,
      p_payload: payload,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Aktion konnte nicht ausgeführt werden.'));
  const obj = asObject<{ ok?: boolean; target?: Partial<SupportTarget> }>(data);
  if (!obj?.ok) throw new Error('Aktion konnte nicht ausgeführt werden.');
  // Aktualisierten Nutzer über die bestehende Sitzung lesen, damit alle Felder stimmen.
  try {
    const fresh = await getSupportSession(sessionId);
    return fresh.target;
  } catch {
    const t = obj.target ?? {};
    const current = normalizeSession({ session_id: sessionId, active: true, target: t });
    if (!current) throw new Error('Aktion ausgeführt, aber Daten konnten nicht geladen werden.');
    return current.target;
  }
}

// Admin: Mitarbeiter-Konten verwalten.
export async function listStaffAccounts(): Promise<AdminStaffAccount[]> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_admin_list_staff'),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Mitarbeiter konnten nicht geladen werden.'));
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row: Record<string, unknown>) => ({
    userId: String(row.user_id || ''),
    email: String(row.email || ''),
    displayName: String(row.display_name || ''),
    username: String(row.username || ''),
    role: String(row.role || ''),
    blocked: Boolean(row.blocked),
    createdAt: String(row.created_at || ''),
  }));
}

export async function grantStaffRole(identifier: string, role: string): Promise<void> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { error } = await withTimeout(
    supabase.rpc('sy_admin_grant_staff', {
      p_identifier: identifier.trim(),
      p_role: role,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Mitarbeiter konnte nicht gespeichert werden.'));
}

export async function revokeStaffRole(userId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { error } = await withTimeout(
    supabase.rpc('sy_admin_revoke_staff', { p_user_id: userId }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Mitarbeiter-Rolle konnte nicht entfernt werden.'));
}

export async function setStaffBlocked(userId: string, blocked: boolean): Promise<void> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { error } = await withTimeout(
    supabase.rpc('sy_admin_set_staff_blocked', { p_user_id: userId, p_blocked: blocked }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Mitarbeiter-Konto konnte nicht geändert werden.'));
}
