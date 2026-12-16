/**
 * Einmaliges Migrations-Skript:
 * Legt alle bereits registrierten Firebase-Auth-Nutzer als Freshdesk-Kontakte an
 * (mit unique_external_id = user.uid) und speichert freshdesk_contact_id in den Custom Claims.
 *
 * Verwendung:
 *   export GOOGLE_APPLICATION_CREDENTIALS="/pfad/zum/service-account.json"
 *   export FRESHDESK_DOMAIN="deine-subdomain"
 *   export FRESHDESK_API_KEY="dein-freshdesk-api-key"
 *   node migrateUsers.js
 */

const admin = require('firebase-admin');
const { getFirestore } = require('firebase-admin/firestore');

const FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID ||
  'ai-studio-staryakchat-94160bc4-8823-4815-b732-2a18e2e93af8';

const rawDomain = (process.env.FRESHDESK_DOMAIN || '')
  .trim()
  .toLowerCase()
  .replace(/^https?:\/\//, '')
  .replace(/\/+$/, '')
  .replace(/\.freshdesk\.com$/, '');
const apiKey = (process.env.FRESHDESK_API_KEY || '').trim();

if (!rawDomain || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(rawDomain)) {
  console.error('Fehler: FRESHDESK_DOMAIN fehlt oder ist ungültig (z. B. "staryak").');
  process.exit(1);
}

if (!apiKey) {
  console.error('Fehler: FRESHDESK_API_KEY fehlt.');
  process.exit(1);
}

const FRESHDESK_BASE = `https://${rawDomain}.freshdesk.com/api/v2`;
const AUTH_HEADER = `Basic ${Buffer.from(`${apiKey}:X`).toString('base64')}`;

const app = admin.apps.length ? admin.app() : admin.initializeApp();
const db = getFirestore(app, FIRESTORE_DATABASE_ID);

async function freshdeskFetch(path, options = {}) {
  const res = await fetch(`${FRESHDESK_BASE}${path}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: AUTH_HEADER,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`Freshdesk HTTP ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }

  return res.status === 204 ? {} : res.json();
}

async function syncSingleUser(user) {
  const existingClaimId = user.customClaims && user.customClaims.freshdesk_contact_id;
  if (existingClaimId) {
    return { status: 'skipped-already-claimed', contactId: String(existingClaimId) };
  }

  let contact = null;

  // 1. Prüfen über unique_external_id
  const byUid = await freshdeskFetch(
    `/contacts?unique_external_id=${encodeURIComponent(user.uid)}`
  ).catch(() => []);
  if (Array.isArray(byUid) && byUid.length > 0) {
    contact = byUid[0];
  }

  // 2. Prüfen über E-Mail
  if (!contact && user.email) {
    const byEmail = await freshdeskFetch(
      `/contacts?email=${encodeURIComponent(user.email)}`
    ).catch(() => []);
    if (Array.isArray(byEmail) && byEmail.length > 0) {
      contact = byEmail[0];
      if (contact.unique_external_id !== user.uid) {
        await freshdeskFetch(`/contacts/${contact.id}`, {
          method: 'PUT',
          body: { unique_external_id: user.uid },
        });
      }
    }
  }

  // 3. Neu anlegen falls nicht vorhanden
  if (!contact) {
    const payload = {
      name: user.displayName || (user.email ? user.email.split('@')[0] : 'StarYak Nutzer'),
      unique_external_id: user.uid,
    };
    if (user.email) payload.email = user.email;
    if (user.phoneNumber) payload.phone = user.phoneNumber;

    contact = await freshdeskFetch('/contacts', {
      method: 'POST',
      body: payload,
    });
  }

  const contactId = String(contact.id);
  const currentClaims = user.customClaims || {};
  await admin.auth().setCustomUserClaims(user.uid, {
    ...currentClaims,
    freshdesk_contact_id: contactId,
  });

  await db
    .collection('users')
    .doc(user.uid)
    .collection('support_sync')
    .doc('meta')
    .set(
      {
        contactId,
        lastSyncSource: 'firebase',
        lastSyncAtMs: Date.now(),
      },
      { merge: true }
    );

  return { status: 'synced', contactId };
}

async function main() {
  let nextPageToken;
  let total = 0;
  let synced = 0;
  let skipped = 0;
  let failed = 0;

  do {
    const listResult = await admin.auth().listUsers(1000, nextPageToken);
    for (const user of listResult.users) {
      total += 1;
      try {
        const res = await syncSingleUser(user);
        if (res.status === 'synced') synced += 1;
        else skipped += 1;
        console.log(`[${user.uid}] ${res.status} -> Freshdesk Contact ${res.contactId}`);
      } catch (err) {
        failed += 1;
        console.error(`[${user.uid}] Fehler:`, err.message);
      }
    }
    nextPageToken = listResult.pageToken;
  } while (nextPageToken);

  console.log(`\nFertig: ${total} geprüft, ${synced} synchronisiert, ${skipped} übersprungen, ${failed} fehlgeschlagen.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Unerwarteter Fehler:', err);
  process.exit(1);
});
