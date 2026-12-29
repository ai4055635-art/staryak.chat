import { isTimeoutError } from './async.ts';

interface ErrorLike {
  code?: string;
  message?: string;
  error_description?: string;
  details?: string;
  hint?: string;
}

function getText(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'string') return error;
  const e = error as ErrorLike;
  return [e.message, e.error_description, e.details, e.hint].filter(Boolean).join(' ');
}

export function isOfflineError(error: unknown): boolean {
  const text = getText(error).toLowerCase();
  return (
    text.includes('failed to fetch') ||
    text.includes('networkerror') ||
    text.includes('load failed') ||
    text.includes('network request failed') ||
    text.includes('fetch failed')
  );
}

function isDuplicateConflict(error: unknown): boolean {
  const e = (error || {}) as ErrorLike;
  const code = String(e.code || '');
  const text = getText(error).toLowerCase();
  return (
    code === '23505' ||
    text.includes('duplicate key') ||
    text.includes('unique constraint') ||
    text.includes('already been registered') ||
    text.includes('already registered')
  );
}

export function mapAuthError(error: unknown): string {
  const e = (error || {}) as ErrorLike;
  const code = String(e.code || '').toLowerCase();
  const text = getText(error).toLowerCase();

  if (isTimeoutError(error)) {
    return 'Die Anmeldung hat zu lange gedauert. Bitte prüfe deine Internetverbindung und versuche es erneut.';
  }
  if (
    code === 'invalid_credentials' ||
    code === 'invalid_grant' ||
    text.includes('invalid login credentials')
  ) {
    return 'E-Mail oder Passwort ist nicht korrekt.';
  }
  if (code === 'email_not_confirmed' || text.includes('email not confirmed')) {
    return 'Bitte bestätige zuerst deine E-Mail-Adresse über den Link in deiner E-Mail.';
  }
  if (
    code === 'user_already_exists' ||
    code === 'email_exists' ||
    text.includes('already registered') ||
    text.includes('already been registered') ||
    text.includes('database error saving new user')
  ) {
    if (text.includes('username') || text.includes('profiles')) {
      return 'Dieser Benutzername ist bereits vergeben. Bitte wähle einen anderen.';
    }
    return 'Diese E-Mail-Adresse oder dieser Benutzername ist bereits registriert. Melde dich stattdessen an.';
  }
  if (code === 'weak_password' || text.includes('password should be at least')) {
    return 'Das Passwort ist zu schwach. Bitte nutze mindestens 6 Zeichen.';
  }
  if (
    code === 'over_email_send_rate_limit' ||
    code === 'over_request_rate_limit' ||
    text.includes('rate limit') ||
    text.includes('too many requests')
  ) {
    return 'Zu viele Versuche. Bitte warte kurz und versuche es erneut.';
  }
  if (
    text.includes('error sending confirmation email') ||
    text.includes('error sending recovery email') ||
    text.includes('error sending change email') ||
    text.includes('error sending magic link') ||
    text.includes('smtp')
  ) {
    return 'Die Bestätigungs-E-Mail konnte nicht gesendet werden. Der E-Mail-Versand des Supabase-Projekts ist nicht korrekt eingerichtet. Bitte versuche es später erneut oder wende dich an den Betreiber.';
  }
  if (code === 'signup_disabled' || text.includes('signups not allowed')) {
    return 'Die Registrierung ist in Supabase derzeit deaktiviert.';
  }
  if (code === 'validation_failed' && text.includes('email')) {
    return 'Bitte gib eine gültige E-Mail-Adresse ein.';
  }
  if (isOfflineError(error)) {
    return 'Keine Verbindung zu Supabase. Bitte prüfe deine Internetverbindung.';
  }
  return (e.message || e.error_description || '').trim() || 'Anmeldung fehlgeschlagen.';
}

export function mapDataError(error: unknown, fallback = 'Daten konnten nicht geladen werden.'): string {
  const e = (error || {}) as ErrorLike;
  const code = String(e.code || '');
  const text = getText(error).toLowerCase();

  if (isTimeoutError(error)) {
    return 'Die Anfrage hat zu lange gedauert. Bitte prüfe deine Verbindung und versuche es erneut.';
  }
  if (isOfflineError(error)) {
    return 'Keine Verbindung zu Supabase. Bitte prüfe deine Internetverbindung.';
  }
  if (code === '42P01' || text.includes('does not exist')) {
    return 'Die Supabase-Tabelle oder Funktion fehlt. Bitte die Datenbank-Migration ausführen.';
  }
  if (
    code === '42501' ||
    text.includes('row-level security') ||
    text.includes('permission denied')
  ) {
    return 'Keine Berechtigung für diese Aktion. Bitte melde dich erneut an.';
  }
  if (code === '23514' || code === '23502' || code === '22001') {
    return 'Die Eingabe ist ungültig oder zu lang.';
  }
  if (isDuplicateConflict(error)) {
    if (text.includes('username')) {
      return 'Dieser Benutzername ist bereits vergeben. Bitte wähle einen anderen.';
    }
    return 'Dieser Eintrag existiert bereits.';
  }
  if (code === 'PGRST301' || code === 'PGRST303' || text.includes('jwt expired')) {
    return 'Deine Sitzung ist abgelaufen. Bitte melde dich erneut an.';
  }
  return (e.message || '').trim() || fallback;
}

export function mapStorageError(error: unknown): string {
  if (isOfflineError(error)) {
    return 'Keine Verbindung zu Supabase. Bitte prüfe deine Internetverbindung.';
  }
  const text = getText(error).toLowerCase();
  if (text.includes('quota')) {
    return 'Der lokale Speicher ist voll. Bitte leere den App-Speicher und versuche es erneut.';
  }
  return 'Sitzung konnte nicht gespeichert werden. Bitte versuche es erneut.';
}
