/**
 * Gemeinsame Eingabe-Validierung und -Bereinigung (Client).
 * Die gleichen Grenzen sind serverseitig in scripts/migrate-resilience.sql abgesichert.
 */

export const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const DISPLAY_NAME_MAX = 60;
export const ABOUT_MAX = 160;
export const GUEST_NAME_MAX = 40;
export const MESSAGE_MAX = 4000;
export const PASSWORD_MIN = 6;
export const RECOVERY_CODE_MIN = 8;
export const RECOVERY_CODE_MAX = 32;

const CONTROL_CHARS_SINGLE_LINE = /[\u0000-\u001F\u007F-\u009F]/g;
const CONTROL_CHARS_MULTI_LINE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

/** Länge in Unicode-Zeichen (Codepoints), damit Emojis nicht zerschnitten werden. */
export function unicodeLength(value: string | null | undefined): number {
  if (typeof value !== 'string' || !value) return 0;
  return Array.from(value).length;
}

export function clampCodePoints(value: string, max: number): string {
  if (typeof value !== 'string') return '';
  if (max <= 0) return '';
  const chars = Array.from(value);
  if (chars.length <= max) return value;
  return chars.slice(0, max).join('');
}

export function normalizeUnicode(value: string): string {
  if (typeof value !== 'string') return '';
  try {
    return value.normalize('NFC');
  } catch {
    // Sehr alte WebViews ohne String.prototype.normalize
    return value;
  }
}

export function stripControlChars(value: string, keepNewlines = false): string {
  const text = typeof value === 'string' ? value : '';
  return text.replace(
    keepNewlines ? CONTROL_CHARS_MULTI_LINE : CONTROL_CHARS_SINGLE_LINE,
    keepNewlines ? '' : ' '
  );
}

/** Einzeiliger Text (Anzeigename, Gruppentitel, Gastname). */
export function sanitizeSingleLine(value: unknown, max: number): string {
  const text = typeof value === 'string' ? value : '';
  const clean = normalizeUnicode(stripControlChars(text, false))
    .replace(/\s+/g, ' ')
    .trim();
  return clampCodePoints(clean, max).trim();
}

/** Anzeigename: darf Emojis und Sonderzeichen enthalten, max. 60 Zeichen. */
export function sanitizeDisplayName(value: unknown): string {
  return sanitizeSingleLine(value, DISPLAY_NAME_MAX);
}

export function sanitizeGuestName(value: unknown): string {
  return sanitizeSingleLine(value, GUEST_NAME_MAX);
}

export function sanitizeGroupTitle(value: unknown): string {
  return sanitizeSingleLine(value, DISPLAY_NAME_MAX);
}

/** Mehrzeilige Beschreibung (Bio): max. 160 Zeichen, Zeilenumbrüche bleiben erhalten. */
export function sanitizeAbout(value: unknown): string {
  const text = typeof value === 'string' ? value : '';
  const clean = normalizeUnicode(
    stripControlChars(text.replace(/\r\n?/g, '\n'), true)
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
  return clampCodePoints(clean, ABOUT_MAX).trim();
}

/** Chat-Nachricht: max. 4000 Zeichen, Zeilenumbrüche und Emojis bleiben erhalten. */
export function sanitizeMessageBody(value: unknown): string {
  const text = typeof value === 'string' ? value : '';
  const clean = normalizeUnicode(
    stripControlChars(text.replace(/\r\n?/g, '\n'), true)
  ).trim();
  return clampCodePoints(clean, MESSAGE_MAX);
}

/** Benutzername / Handle: immer ein ASCII-Slug, getrennt vom Anzeigenamen. */
export function sanitizeUsername(value: unknown): string {
  const text = typeof value === 'string' ? value : '';
  let normalized = text.trim().toLowerCase();
  try {
    normalized = normalized.normalize('NFKC');
  } catch {
    // ignore
  }
  return clampCodePoints(
    normalized.replace(/^@+/, '').replace(/[^a-z0-9_]/g, ''),
    20
  );
}

export function isValidUsername(value: string): boolean {
  return USERNAME_PATTERN.test(value);
}

export function isValidEmail(value: string): boolean {
  if (typeof value !== 'string') return false;
  const clean = value.trim().toLowerCase();
  if (!clean || clean.length > 254) return false;
  if (!EMAIL_PATTERN.test(clean)) return false;
  if (clean.includes('..')) return false;
  const domain = clean.split('@')[1] || '';
  if (domain.startsWith('.') || domain.endsWith('.')) return false;
  return true;
}

/**
 * Passwort-Regeln: mindestens 6 Zeichen, nicht nur Leerzeichen, mindestens
 * ein Buchstabe oder eine Zahl. Gibt eine klare Fehlermeldung oder null zurück.
 */
export function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length === 0) {
    return 'Bitte gib ein Passwort ein.';
  }
  if (password.trim().length === 0) {
    return 'Das Passwort darf nicht nur aus Leerzeichen bestehen.';
  }
  if (password.length < PASSWORD_MIN) {
    return 'Das Passwort muss mindestens 6 Zeichen lang sein.';
  }
  if (password.trim().length < PASSWORD_MIN) {
    return 'Das Passwort muss mindestens 6 Zeichen lang sein. Leerzeichen am Anfang oder Ende zählen nicht.';
  }
  if (!/[\p{L}\p{N}]/u.test(password)) {
    return 'Das Passwort muss mindestens einen Buchstaben oder eine Zahl enthalten.';
  }
  return null;
}

/** Apple „E-Mail verbergen“-Adressen (privaterelay.appleid.com). */
export function isPrivateRelayEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase().endsWith('@privaterelay.appleid.com');
}

/**
 * Fallback-Anzeigename für neue Profile.
 * Bevorzugt Metadaten (z. B. Apple-Name), dann Benutzername, dann E-Mail.
 * Versteckte Relay-Adressen werden nie als Name verwendet.
 */
export function deriveFallbackDisplayName(input: {
  metadata?: Record<string, unknown> | null;
  email?: string | null;
  username?: string | null;
}): string {
  const meta = input.metadata || {};
  const candidates = [meta.display_name, meta.full_name, meta.name, meta.given_name];
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const clean = sanitizeDisplayName(candidate);
      if (clean) return clean;
    }
  }
  const username = sanitizeUsername(input.username || '');
  if (username) return username;
  const email = (input.email || '').trim();
  if (email && !isPrivateRelayEmail(email) && email.includes('@')) {
    const local = sanitizeDisplayName(email.split('@')[0]);
    if (local) return local;
  }
  return 'StarYak Nutzer';
}

export function validateRecoveryCode(value: unknown): string | null {
  if (typeof value !== 'string') return 'Bitte gib einen Wiederherstellungscode ein.';
  const clean = value.trim();
  if (clean.length < RECOVERY_CODE_MIN || clean.length > RECOVERY_CODE_MAX) {
    return 'Der Wiederherstellungscode muss 8 bis 32 Zeichen haben.';
  }
  return null;
}
