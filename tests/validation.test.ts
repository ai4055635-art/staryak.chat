import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABOUT_MAX,
  DISPLAY_NAME_MAX,
  MESSAGE_MAX,
  clampCodePoints,
  deriveFallbackDisplayName,
  isPrivateRelayEmail,
  isValidEmail,
  isValidUsername,
  sanitizeAbout,
  sanitizeDisplayName,
  sanitizeGuestName,
  sanitizeMessageBody,
  sanitizeUsername,
  unicodeLength,
  validatePassword,
  validateRecoveryCode,
} from '../src/lib/validation.ts';

test('Emojis in Anzeigenamen bleiben intakt und NFC-normalisiert', () => {
  const decomposed = 'Jose\u0301 🎮🚀';
  const clean = sanitizeDisplayName(decomposed);
  assert.equal(clean, 'José 🎮🚀');
  assert.equal(clean, clean.normalize('NFC'));
});

test('Anzeigename wird nach Codepoints gekürzt (kein halbes Emoji)', () => {
  const long = '🚀'.repeat(DISPLAY_NAME_MAX + 10);
  const clean = sanitizeDisplayName(long);
  assert.equal(unicodeLength(clean), DISPLAY_NAME_MAX);
  assert.ok(!clean.includes('\uFFFD'));
});

test('Steuerzeichen werden entfernt, Zeilenumbrüche in Bio erhalten', () => {
  const dirty = 'Hallo\u0000 Welt\u0007\nZeile 2\r\nZeile 3';
  const clean = sanitizeAbout(dirty);
  assert.equal(clean.includes('\u0000'), false);
  assert.equal(clean.includes('\u0007'), false);
  assert.ok(clean.includes('\nZeile 2\nZeile 3'));
});

test('Bio mit 5.000 Wörtern wird auf das Limit gekürzt', () => {
  const bio = Array.from({ length: 5000 }, () => 'Wort').join(' ');
  const clean = sanitizeAbout(bio);
  assert.ok(unicodeLength(clean) <= ABOUT_MAX);
  assert.ok(unicodeLength(clean) >= ABOUT_MAX - 1);
});

test('Nachricht mit 5000 Zeichen wird auf 4000 gekürzt', () => {
  const clean = sanitizeMessageBody('a'.repeat(5000));
  assert.equal(unicodeLength(clean), MESSAGE_MAX);
});

test('Benutzername ist ein ASCII-Slug, getrennt vom Anzeigenamen', () => {
  assert.equal(sanitizeUsername('  @Max_Gamer_99 '), 'max_gamer_99');
  assert.equal(sanitizeUsername('Müller🎮'), 'mller');
  assert.equal(isValidUsername('max_gamer_99'), true);
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('Max'), false);
});

test('Gastname: Emoji bleibt, Länge 40', () => {
  assert.equal(sanitizeGuestName('  🎉 Gast  123 '), '🎉 Gast 123');
  assert.equal(unicodeLength(sanitizeGuestName('x'.repeat(100))), 40);
});

test('Passwort nur aus Leerzeichen wird abgelehnt', () => {
  assert.ok(validatePassword('        '));
  assert.ok(validatePassword(''));
  assert.ok(validatePassword('   abc'));
  assert.ok(validatePassword('12345'));
  assert.match(validatePassword('      ') || '', /Leerzeichen/);
});

test('Gültige Passwörter werden akzeptiert', () => {
  assert.equal(validatePassword('geheim123'), null);
  assert.equal(validatePassword('Passwort mit Leerzeichen'), null);
  assert.equal(validatePassword('123456'), null);
  assert.equal(validatePassword('äöüäöü'), null);
});

test('Passwort ohne Buchstaben oder Zahl wird abgelehnt', () => {
  assert.ok(validatePassword('!!!!!!'));
});

test('E-Mail-Validierung lehnt leere/ungültige Werte ab', () => {
  assert.equal(isValidEmail(''), false);
  assert.equal(isValidEmail('   '), false);
  assert.equal(isValidEmail('foo'), false);
  assert.equal(isValidEmail('foo@bar'), false);
  assert.equal(isValidEmail('foo@bar..de'), false);
  assert.equal(isValidEmail('name@domain.de'), true);
  assert.equal(isValidEmail(' name@domain.de '), true);
});

test('Wiederherstellungscode: 8 bis 32 Zeichen', () => {
  assert.ok(validateRecoveryCode('kurz'));
  assert.equal(validateRecoveryCode('ABCDEFGH'), null);
  assert.ok(validateRecoveryCode('x'.repeat(33)));
});

test('Apple-Relay-Adresse wird erkannt und nicht als Name genutzt', () => {
  const relay = 'abc123@privaterelay.appleid.com';
  assert.equal(isPrivateRelayEmail(relay), true);
  assert.equal(isPrivateRelayEmail('name@domain.de'), false);
  const name = deriveFallbackDisplayName({
    metadata: {},
    email: relay,
    username: 'apple_user',
  });
  assert.equal(name, 'apple_user');
  const onlyRelay = deriveFallbackDisplayName({ metadata: {}, email: relay, username: null });
  assert.equal(onlyRelay, 'StarYak Nutzer');
});

test('Fallback-Name bevorzugt Metadaten (z. B. Apple-Name)', () => {
  const name = deriveFallbackDisplayName({
    metadata: { full_name: '  Anna  🍎 ' },
    email: 'relay@privaterelay.appleid.com',
    username: 'anna',
  });
  assert.equal(name, 'Anna 🍎');
});

test('clampCodePoints zerschneidet keine Surrogate-Paare', () => {
  assert.equal(clampCodePoints('🎮🎮🎮', 2), '🎮🎮');
});
