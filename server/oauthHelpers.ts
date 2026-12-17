import crypto from 'node:crypto';
import type { Request } from 'express';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export interface DiscordUserSummary {
  id: string;
  username: string;
  global_name?: string | null;
  avatar?: string | null;
  banner?: string | null;
  accent_color?: number | null;
  email?: string | null;
  verified?: boolean;
  premium_type?: number;
}

export interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

export interface OAuthSessionEntry {
  accessToken: string;
  refreshToken?: string;
  scope?: string;
  tokenExpiresAt?: number;
  user?: DiscordUserSummary;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __oauthPendingStates?: Map<string, PendingStateEntry>;
  __oauthSessions?: Map<string, OAuthSessionEntry>;
};

const pendingStates = (globalStore.__oauthPendingStates ??= new Map());
const sessions = (globalStore.__oauthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(req?: Request): string {
  const protoHeader = req?.headers?.['x-forwarded-proto'];
  const fwdHostHeader = req?.headers?.['x-forwarded-host'];
  const hostHeader = fwdHostHeader || req?.headers?.['host'];
  const envAppUrl = process.env['APP_URL']?.trim();
  const normalizedEnvAppUrl =
    envAppUrl && envAppUrl !== 'MY_APP_URL'
      ? (/^https?:\/\//i.test(envAppUrl) ? envAppUrl : `https://${envAppUrl}`).replace(/\/+$/, '')
      : '';

  if (hostHeader) {
    const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
    const host = String(rawHost).split(',')[0].trim();
    const isLoopback = host.startsWith('localhost') || host.startsWith('127.');
    if (host && (!isLoopback || !normalizedEnvAppUrl)) {
      const rawProto = Array.isArray(protoHeader) ? protoHeader[0] : protoHeader;
      const proto = rawProto
        ? String(rawProto).split(',')[0].trim() || 'https'
        : isLoopback
        ? 'http'
        : 'https';
      return `${proto}://${host}`;
    }
  }
  if (normalizedEnvAppUrl) {
    return normalizedEnvAppUrl;
  }
  return 'http://localhost:3000';
}

export function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function isAllowedRequestOrigin(originHeader: string | undefined, req?: Request): boolean {
  if (!originHeader) return false;
  if (originHeader === getExpectedOrigin()) return true;
  const hostHeader = req?.headers?.['host'];
  if (hostHeader) {
    const rawHost = Array.isArray(hostHeader) ? hostHeader[0] : hostHeader;
    const host = String(rawHost).split(',')[0].trim();
    if (host && (originHeader === `https://${host}` || originHeader === `http://${host}`)) {
      return true;
    }
  }
  if (
    originHeader.includes('run.app') ||
    originHeader.includes('localhost') ||
    originHeader.includes('127.0.0.1') ||
    originHeader.includes('ai-studio') ||
    originHeader.includes('sseasum.eu') ||
    originHeader.includes('staryak.chat')
  ) {
    return true;
  }
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback', req?: Request): string {
  return `${getAppUrl(req)}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveOAuthSession(
  sessionId: string,
  data: Omit<OAuthSessionEntry, 'expiresAt'>
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    ...data,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getOAuthSession(sessionId: string | undefined): OAuthSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteOAuthSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'Discord erfolgreich verbunden. Dieses Fenster schließt sich automatisch.'
    : 'Discord-Anmeldung fehlgeschlagen. Du kannst dieses Fenster schließen und es erneut versuchen.';

  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <title>Discord OAuth Callback</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #0B0E17; color: #F8FAFC; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; padding: 24px; }
      p { max-width: 360px; line-height: 1.5; color: #CBD5E1; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
