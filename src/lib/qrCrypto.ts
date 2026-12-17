import { MOBILE_ROUTE, SITE_URL } from './supabase';

export interface QrCredentials {
  token: string;
  secret: string;
}

export interface SessionTokens {
  access_token: string;
  refresh_token: string;
}

const PBKDF2_ITERATIONS = 150_000;
const SALT = 'staryak-qr-login-v1';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function getCrypto(): Crypto {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('crypto_unavailable');
  }
  return crypto;
}

export function randomBytesHex(byteCount = 16): string {
  const bytes = new Uint8Array(byteCount);
  getCrypto().getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padding = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4));
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + padding);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomSecret(byteCount = 32): string {
  const bytes = new Uint8Array(byteCount);
  getCrypto().getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function buildQrLoginContent(credentials: QrCredentials): string {
  return `${SITE_URL}${MOBILE_ROUTE}?qr=${credentials.token}.${credentials.secret}`;
}

export function parseQrLoginContent(raw: string): QrCredentials | null {
  const text = (raw || '').trim();
  if (!text) return null;

  let candidate: string | null = null;
  if (text.includes('qr=')) {
    const index = text.indexOf('qr=');
    const after = text.slice(index + 3);
    candidate = decodeURIComponent(after.split('&')[0].split('#')[0]);
  } else if (/^[a-f0-9]+\.[A-Za-z0-9_-]+$/i.test(text)) {
    candidate = text;
  }
  if (!candidate) return null;

  const parts = candidate.split('.');
  if (parts.length !== 2) return null;
  const [token, secret] = parts;
  if (!/^[a-f0-9]{16,128}$/i.test(token)) return null;
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(secret)) return null;
  return { token: token.toLowerCase(), secret };
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const subtle = getCrypto().subtle;
  const keyMaterial = await subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: encoder.encode(SALT),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptSessionTokens(tokens: SessionTokens, secret: string): Promise<string> {
  if (!tokens.access_token || !tokens.refresh_token) {
    throw new Error('missing_session_tokens');
  }
  const subtle = getCrypto().subtle;
  const key = await deriveAesKey(secret);
  const iv = new Uint8Array(12);
  getCrypto().getRandomValues(iv);
  const plaintext = encoder.encode(
    JSON.stringify({ v: 1, access_token: tokens.access_token, refresh_token: tokens.refresh_token })
  );
  const ciphertext = await subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(ciphertext))}`;
}

export async function decryptSessionTokens(payload: string, secret: string): Promise<SessionTokens> {
  try {
    const parts = payload.split('.');
    if (parts.length !== 2) throw new Error('invalid_payload');
    const iv = base64UrlToBytes(parts[0]);
    const ciphertext = base64UrlToBytes(parts[1]);
    const key = await deriveAesKey(secret);
    const subtle = getCrypto().subtle;
    const plain = await subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
    const parsed = JSON.parse(decoder.decode(plain)) as Partial<SessionTokens> & { v?: number };
    if (!parsed.access_token || !parsed.refresh_token) throw new Error('invalid_payload');
    return { access_token: parsed.access_token, refresh_token: parsed.refresh_token };
  } catch (error) {
    if (error instanceof Error && error.message === 'crypto_unavailable') {
      throw error;
    }
    throw new Error('invalid_payload');
  }
}
