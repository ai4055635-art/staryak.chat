import { supabase } from './supabase';
import { mapDataError } from './errors';
import type { MessageRow } from '../types';
import { DEFAULT_TIMEOUT_MS, withTimeout } from './async';
import { sanitizeGuestName, sanitizeMessageBody } from './validation';

export interface GuestSession {
  guestId: string;
  displayName: string;
  roomId: string;
  token: string;
}

export interface GuestLinkState {
  token: string | null;
  active: boolean;
  is_host: boolean;
}

export interface GuestRoomState {
  guestId: string;
  displayName: string;
  roomId: string;
  roomTitle: string;
  roomKind: string;
  messages: MessageRow[];
}

export interface PendingGuestClaim {
  token: string;
  guestId: string;
  displayName: string;
  roomId: string;
}

const SESSION_PREFIX = 'staryak-guest-session:';
const PENDING_CLAIM_KEY = 'staryak-pending-guest-claim';
const BANNER_DISMISS_PREFIX = 'staryak-guest-banner-dismissed:';

function asObject<T>(data: unknown): T | null {
  if (!data) return null;
  if (Array.isArray(data)) return (data[0] as T) ?? null;
  return data as T;
}

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

export function guestTokenForPath(pathname: string): string | null {
  const clean = pathname.replace(/\/+$/, '');
  const match = clean.match(/^\/j\/([A-Za-z0-9_-]{8,128})$/);
  return match ? match[1] : null;
}

export function loadGuestSession(token: string): GuestSession | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(`${SESSION_PREFIX}${token}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<{
      guest_id: string;
      display_name: string;
      room_id: string;
    }>;
    if (!parsed.guest_id || !parsed.room_id) return null;
    return {
      guestId: String(parsed.guest_id),
      displayName: String(parsed.display_name || 'Gast'),
      roomId: String(parsed.room_id),
      token,
    };
  } catch {
    return null;
  }
}

export function saveGuestSession(session: GuestSession): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(
      `${SESSION_PREFIX}${session.token}`,
      JSON.stringify({
        guest_id: session.guestId,
        display_name: session.displayName,
        room_id: session.roomId,
      })
    );
  } catch {
    // Speicher kann blockiert sein; die Sitzung bleibt dann nur im Speicher.
  }
}

export function clearGuestSession(token: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(`${SESSION_PREFIX}${token}`);
  } catch {
    // ignore
  }
}

export function savePendingClaim(claim: PendingGuestClaim): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(PENDING_CLAIM_KEY, JSON.stringify(claim));
  } catch {
    // ignore
  }
}

export function loadPendingClaim(): PendingGuestClaim | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(PENDING_CLAIM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingGuestClaim>;
    if (!parsed.token || !parsed.guestId) return null;
    return {
      token: String(parsed.token),
      guestId: String(parsed.guestId),
      displayName: String(parsed.displayName || ''),
      roomId: String(parsed.roomId || ''),
    };
  } catch {
    return null;
  }
}

export function clearPendingClaim(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(PENDING_CLAIM_KEY);
  } catch {
    // ignore
  }
}

export function isGuestBannerDismissed(guestId: string): boolean {
  if (!isBrowser()) return false;
  try {
    return window.sessionStorage.getItem(`${BANNER_DISMISS_PREFIX}${guestId}`) === '1';
  } catch {
    return false;
  }
}

export function dismissGuestBanner(guestId: string): void {
  if (!isBrowser()) return;
  try {
    window.sessionStorage.setItem(`${BANNER_DISMISS_PREFIX}${guestId}`, '1');
  } catch {
    // ignore
  }
}

export async function getGuestLink(conversationId: string): Promise<GuestLinkState> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_get_guest_link', {
      p_conversation_id: conversationId,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Gast-Link konnte nicht geladen werden.'));
  const obj = asObject<GuestLinkState>(data);
  return {
    token: obj?.token ? String(obj.token) : null,
    active: Boolean(obj?.active),
    is_host: Boolean(obj?.is_host),
  };
}

export async function createGuestLink(conversationId: string): Promise<GuestLinkState> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_create_guest_link', {
      p_conversation_id: conversationId,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Gast-Link konnte nicht erstellt werden.'));
  const obj = asObject<GuestLinkState>(data);
  if (!obj?.token) throw new Error('Gast-Link konnte nicht erstellt werden.');
  return {
    token: String(obj.token),
    active: Boolean(obj.active),
    is_host: Boolean(obj.is_host),
  };
}

export async function revokeGuestLink(conversationId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { error } = await withTimeout(
    supabase.rpc('sy_revoke_guest_link', {
      p_conversation_id: conversationId,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Gast-Link konnte nicht deaktiviert werden.'));
}

export async function joinGuestRoom(
  token: string,
  displayName: string
): Promise<GuestSession> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const cleanName = sanitizeGuestName(displayName);
  if (!cleanName) throw new Error('Bitte gib einen Spitznamen ein.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_guest_join', {
      p_token: token,
      p_display_name: cleanName,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Der Gast-Raum konnte nicht geöffnet werden.'));
  const obj = asObject<{
    guest_id: string;
    display_name: string;
    room_id: string;
  }>(data);
  if (!obj?.guest_id || !obj.room_id) {
    throw new Error('Der Gast-Raum konnte nicht geöffnet werden.');
  }
  const session: GuestSession = {
    guestId: String(obj.guest_id),
    displayName: String(obj.display_name || cleanName),
    roomId: String(obj.room_id),
    token,
  };
  saveGuestSession(session);
  return session;
}

export async function fetchGuestRoom(
  token: string,
  guestId: string
): Promise<GuestRoomState> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_guest_room', {
      p_token: token,
      p_guest_id: guestId,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Der Gast-Raum konnte nicht geladen werden.'));
  const obj = asObject<{
    guest_id: string;
    display_name: string;
    room_id: string;
    room_title: string;
    room_kind: string;
    messages: MessageRow[];
  }>(data);
  if (!obj?.room_id) throw new Error('Der Gast-Raum konnte nicht geladen werden.');
  return {
    guestId: String(obj.guest_id || guestId),
    displayName: String(obj.display_name || 'Gast'),
    roomId: String(obj.room_id),
    roomTitle: String(obj.room_title || 'Privater Chat'),
    roomKind: String(obj.room_kind || 'group'),
    messages: Array.isArray(obj.messages) ? obj.messages : [],
  };
}

export async function sendGuestMessage(
  token: string,
  guestId: string,
  body: string
): Promise<MessageRow> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const cleanBody = sanitizeMessageBody(body);
  if (!cleanBody) throw new Error('Die Nachricht ist leer.');
  const { data, error } = await withTimeout(
    supabase.rpc('sy_guest_send_message', {
      p_token: token,
      p_guest_id: guestId,
      p_body: cleanBody,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) throw new Error(mapDataError(error, 'Nachricht konnte nicht gesendet werden.'));
  const row = asObject<MessageRow>(data);
  if (!row?.id) throw new Error('Nachricht konnte nicht gesendet werden.');
  return row;
}

export async function claimPendingGuestRoom(): Promise<string | null> {
  const pending = loadPendingClaim();
  if (!pending || !supabase) return null;
  const { data, error } = await withTimeout(
    supabase.rpc('sy_claim_guest_room', {
      p_token: pending.token,
      p_guest_id: pending.guestId,
    }),
    DEFAULT_TIMEOUT_MS
  );
  if (error) {
    throw new Error(mapDataError(error, 'Der Gast-Raum konnte nicht übernommen werden.'));
  }
  const obj = asObject<{ conversation_id: string }>(data);
  clearPendingClaim();
  clearGuestSession(pending.token);
  return obj?.conversation_id ? String(obj.conversation_id) : null;
}
