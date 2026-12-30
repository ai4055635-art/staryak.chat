import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hexToBytes,
  toDiscord,
  toImport,
  verifySignature,
  type DiscordMessage,
} from '../supabase/functions/discord-bridge/format.ts';

const message = (patch: Partial<DiscordMessage>): DiscordMessage => ({
  id: '1', type: 0, content: 'Hallo', author: { username: 'tom', global_name: 'Tom' }, ...patch,
});

test('Discord-Nachricht wird übernommen', () => {
  assert.deepEqual(toImport(message({})), { id: '1', name: 'Tom', body: 'Hallo' });
});

test('Bots, Webhooks, Systemmeldungen und leere Nachrichten werden ausgelassen', () => {
  assert.equal(toImport(message({ author: { username: 'x', bot: true } })), null);
  assert.equal(toImport(message({ webhook_id: '5' })), null);
  assert.equal(toImport(message({ type: 7 })), null);
  assert.equal(toImport(message({ content: '  ' })), null);
});

test('Erwähnungen, Emojis und Anhänge werden lesbar', () => {
  const result = toImport(message({
    content: 'Hi <@42> <:gg:99>',
    mentions: [{ id: '42', username: 'mira' }],
    attachments: [{ url: 'https://cdn.example/bild.png' }],
  }));
  assert.equal(result?.body, 'Hi @mira :gg:\nhttps://cdn.example/bild.png');
});

test('Lange Nachrichten werden geteilt, der Name kann nichts formatieren', () => {
  const parts = toDiscord('**Al\nex**', 'a'.repeat(4000));
  assert.equal(parts.length, 3);
  assert.ok(parts[0].startsWith('**Alex:** a'));
  assert.ok(parts.every((part) => part.length <= 2000));
});

test('Nur echte Discord-Signaturen werden angenommen', async () => {
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const hex = (data: ArrayBuffer) => Buffer.from(data).toString('hex');
  const publicKey = hex(await crypto.subtle.exportKey('raw', pair.publicKey));
  const signature = hex(await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, new TextEncoder().encode('123{"type":1}')));
  assert.equal(await verifySignature(publicKey, signature, '123', '{"type":1}'), true);
  assert.equal(await verifySignature(publicKey, signature, '124', '{"type":1}'), false);
  assert.equal(await verifySignature(publicKey, '', '123', '{"type":1}'), false);
  assert.equal(hexToBytes('zz'), null);
});
