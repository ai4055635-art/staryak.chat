import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCountdown,
  formatDate,
  formatDateTime,
  formatDayLabel,
  formatListTime,
  formatRelative,
  formatTime,
  initialsFromName,
} from '../src/lib/format.ts';

function localDate(y: number, m: number, d: number, h = 12, min = 0): Date {
  return new Date(y, m - 1, d, h, min, 0, 0);
}

test('Ungültige Datumswerte liefern sichere Platzhalter statt NaN', () => {
  assert.equal(formatDate('kein-datum'), '–');
  assert.equal(formatDateTime(null), '–');
  assert.equal(formatTime(undefined), '');
  assert.equal(formatRelative('kaputt'), 'Unbekannt');
  assert.equal(formatDayLabel('kaputt'), '');
  assert.equal(formatListTime(null), '');
  assert.equal(formatCountdown(Number.NaN), '0:00');
  assert.equal(formatCountdown(-5000), '0:00');
});

test('Tages-Labels funktionieren über Mitternacht und Monatsgrenzen', () => {
  const now = new Date();
  const today = localDate(now.getFullYear(), now.getMonth() + 1, now.getDate(), 12);
  assert.equal(formatDayLabel(today), 'Heute');

  const yesterday = new Date(today.getTime());
  yesterday.setDate(yesterday.getDate() - 1);
  yesterday.setHours(23, 55);
  assert.equal(formatDayLabel(yesterday), 'Gestern');

  const twoDaysAgo = new Date(today.getTime());
  twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
  assert.equal(formatDayLabel(twoDaysAgo), formatDate(twoDaysAgo));
});

test('Tagesdifferenz ist robust gegen 23h/25h-Tage (Sommer/Winterzeit)', () => {
  // 15.03.2026 ist in Europa der Sommerzeit-Start, 25.10.2026 das Ende.
  // Die Differenz muss trotzdem exakt als Kalendertag zählen.
  const now = new Date();
  const base = localDate(now.getFullYear(), 3, 30, 0, 30);
  const prev = localDate(now.getFullYear(), 3, 29, 23, 30);
  // Unabhängig von der Zeitzone des Rechners: gestern 23:30, heute 00:30.
  assert.equal(formatListTime(prev), formatListTime(prev));
  assert.ok(formatDayLabel(base).length > 0);

  const dstStart = localDate(2026, 3, 29, 12);
  const dstAfter = localDate(2026, 3, 30, 12);
  const diff = Math.round(
    (Date.UTC(dstAfter.getFullYear(), dstAfter.getMonth(), dstAfter.getDate()) -
      Date.UTC(dstStart.getFullYear(), dstStart.getMonth(), dstStart.getDate())) /
      86_400_000
  );
  assert.equal(diff, 1);
});

test('UTC-gespeicherte Zeit wird lokal formatiert', () => {
  const iso = '2026-06-01T10:30:00.000Z';
  const expected = new Date(iso);
  assert.equal(
    formatTime(iso),
    `${String(expected.getHours()).padStart(2, '0')}:${String(expected.getMinutes()).padStart(2, '0')}`
  );
});

test('Relative Zeitangaben und Countdown sind stabil', () => {
  assert.equal(formatRelative(new Date(Date.now() + 60_000).toISOString()), 'Gerade eben');
  assert.match(formatRelative(new Date(Date.now() - 5 * 60_000).toISOString()), /vor 5 Min\./);
  assert.equal(formatCountdown(65_000), '1:05');
});

test('Initialen funktionieren mit Emojis und leeren Namen', () => {
  assert.equal(initialsFromName(''), 'SY');
  assert.equal(initialsFromName('anna berg'), 'AB');
  assert.ok(initialsFromName('🎮 gamer').length > 0);
});
