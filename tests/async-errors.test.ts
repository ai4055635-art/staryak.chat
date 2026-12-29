import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TIMEOUT_MS,
  TimeoutError,
  isTimeoutError,
  withTimeout,
  withTimeoutRetry,
} from '../src/lib/async.ts';
import { mapAuthError, mapDataError } from '../src/lib/errors.ts';

test('withTimeout gibt rechtzeitige Ergebnisse weiter', async () => {
  const value = await withTimeout(Promise.resolve('ok'), 1000);
  assert.equal(value, 'ok');
});

test('withTimeout bricht bei langsamer Anfrage mit TimeoutError ab', async () => {
  const slow = new Promise<string>((resolve) => setTimeout(() => resolve('zu spät'), 200));
  await assert.rejects(withTimeout(slow, 20), (error) => {
    assert.ok(error instanceof TimeoutError);
    assert.equal(isTimeoutError(error), true);
    return true;
  });
});

test('withTimeoutRetry versucht es bei Timeout genau einmal erneut', async () => {
  let calls = 0;
  const result = await withTimeoutRetry(async () => {
    calls += 1;
    if (calls === 1) await new Promise((resolve) => setTimeout(resolve, 100));
    return 'fertig';
  }, 20);
  assert.equal(result, 'fertig');
  assert.equal(calls, 2);
});

test('withTimeoutRetry wirft andere Fehler sofort weiter', async () => {
  let calls = 0;
  await assert.rejects(
    withTimeoutRetry(async () => {
      calls += 1;
      throw new Error('boom');
    }, DEFAULT_TIMEOUT_MS),
    /boom/
  );
  assert.equal(calls, 1);
});

test('Timeout-Fehler erhalten eine klare deutsche Meldung', () => {
  assert.match(mapAuthError(new TimeoutError()), /zu lange gedauert/);
  assert.match(mapDataError(new TimeoutError()), /zu lange gedauert/);
});

test('Doppel-Registrierung / doppelter Benutzername wird verständlich gemeldet', () => {
  const duplicate = { code: '23505', message: 'duplicate key value violates unique constraint "profiles_username_lower_key"' };
  assert.match(mapDataError(duplicate), /bereits vergeben/);
  assert.match(
    mapAuthError({ code: '23505', message: 'Database error saving new user: duplicate key (username)' }),
    /bereits vergeben/
  );
  assert.match(
    mapAuthError({ message: 'User already registered' }),
    /bereits registriert/
  );
});

test('Offline- und Validierungsfehler bleiben verständlich', () => {
  assert.match(mapDataError({ message: 'Failed to fetch' }), /Keine Verbindung/);
  assert.match(mapDataError({ code: '23514' }), /ungültig oder zu lang/);
  assert.match(mapAuthError({ code: 'invalid_credentials' }), /nicht korrekt/);
});
