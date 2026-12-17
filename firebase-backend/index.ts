import * as crypto from 'node:crypto';
import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import * as functionsV1 from 'firebase-functions/v1';
import { setGlobalOptions } from 'firebase-functions/v2';
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';

// ---------------------------------------------------------------------------
// Global Configuration & Secrets (Firebase Secret Manager)
// ---------------------------------------------------------------------------
// Set secrets via Firebase CLI before deploying:
//   firebase functions:secrets:set FRESHDESK_API_KEY
//   firebase functions:secrets:set FRESHDESK_DOMAIN        (e.g. "staryak" or "staryak.freshdesk.com")
//   firebase functions:secrets:set FRESHDESK_WEBHOOK_SECRET
// ---------------------------------------------------------------------------

setGlobalOptions({ region: 'europe-west1' });

const FRESHDESK_API_KEY = defineSecret('FRESHDESK_API_KEY');
const FRESHDESK_DOMAIN = defineSecret('FRESHDESK_DOMAIN');
const FRESHDESK_WEBHOOK_SECRET = defineSecret('FRESHDESK_WEBHOOK_SECRET');

const FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID ||
  'ai-studio-staryakchat-94160bc4-8823-4815-b732-2a18e2e93af8';

const app = admin.apps.length ? admin.app() : admin.initializeApp();
const db = getFirestore(app, FIRESTORE_DATABASE_ID);

const ANTI_LOOP_WINDOW_MS = 15_000;
const FRESHDESK_SUBDOMAIN_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FreshdeskContact {
  id: number;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile?: string | null;
  address?: string | null;
  job_title?: string | null;
  company_id?: number | null;
  unique_external_id?: string | null;
}

interface FreshdeskConversation {
  id: number;
  body?: string | null;
  body_text?: string | null;
  incoming?: boolean;
  private?: boolean;
  user_id?: number;
  created_at?: string;
}

interface FreshdeskTicket {
  id: number;
  subject?: string;
  description?: string | null;
  description_text?: string | null;
  status?: number;
  requester_id?: number;
  created_at?: string;
  updated_at?: string;
  conversations?: FreshdeskConversation[];
}

export interface FreshdeskProfileDto {
  contactId: string;
  name: string;
  email: string;
  phone: string;
  mobile: string;
  company: string;
  jobTitle: string;
  address: string;
}

interface SupportSyncMeta {
  contactId?: string;
  openTicketId?: number;
  companyName?: string;
  lastSyncSource?: 'firebase' | 'freshdesk';
  lastSyncAtMs?: number;
}

// ---------------------------------------------------------------------------
// Security & Normalization Helpers
// ---------------------------------------------------------------------------

function normalizeFreshdeskBaseUrl(rawDomain: string): string {
  const cleaned = rawDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '')
    .replace(/\.freshdesk\.com$/, '');

  if (!FRESHDESK_SUBDOMAIN_REGEX.test(cleaned)) {
    throw new HttpsError(
      'failed-precondition',
      'FRESHDESK_DOMAIN Secret ist ungültig konfiguriert.'
    );
  }
  return `https://${cleaned}.freshdesk.com/api/v2`;
}

function timingSafeSecretEquals(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractWebhookSecret(req: { headers: Record<string, string | string[] | undefined> }): string {
  const raw = req.headers['x-webhook-secret'];
  if (Array.isArray(raw)) return (raw[0] || '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

function sanitizeString(value: unknown, maxLength = 250): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function plainTextToSafeHtml(text: string): string {
  const escaped = escapeHtml(text);
  return `<div>${escaped.replace(/\r?\n/g, '<br/>')}</div>`;
}

function stripHtmlToPlainText(htmlOrText: string): string {
  if (!htmlOrText) return '';
  return htmlOrText
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(p|div|li|tr)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toE164OrUndefined(phone: string): string | undefined {
  const compact = phone.replace(/[\s\-()/]/g, '');
  if (!compact) return undefined;
  if (E164_PHONE_REGEX.test(compact)) return compact;
  return undefined;
}

class FreshdeskHttpError extends Error {
  status: number;
  bodyText: string;
  constructor(status: number, bodyText: string) {
    super(`Freshdesk API error (${status})`);
    this.status = status;
    this.bodyText = bodyText;
  }
}

async function freshdeskRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: Record<string, unknown>;
  } = {}
): Promise<T> {
  const baseUrl = normalizeFreshdeskBaseUrl(FRESHDESK_DOMAIN.value());
  const apiKey = FRESHDESK_API_KEY.value().trim();
  if (!apiKey) {
    throw new HttpsError('failed-precondition', 'FRESHDESK_API_KEY Secret fehlt.');
  }

  const authHeader = `Basic ${Buffer.from(`${apiKey}:X`).toString('base64')}`;
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      Authorization: authHeader,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new FreshdeskHttpError(response.status, errBody.slice(0, 500));
  }

  if (response.status === 204) {
    return {} as T;
  }
  return (await response.json()) as T;
}

function getSyncMetaRef(uid: string) {
  return db.collection('users').doc(uid).collection('support_sync').doc('meta');
}

function getLatestReplyRef(uid: string) {
  return db.collection('users').doc(uid).collection('support_sync').doc('latest_reply');
}

async function getSyncMeta(uid: string): Promise<SupportSyncMeta> {
  const snap = await getSyncMetaRef(uid).get();
  if (!snap.exists) return {};
  return (snap.data() || {}) as SupportSyncMeta;
}

async function updateSyncMeta(uid: string, patch: Partial<SupportSyncMeta>): Promise<void> {
  await getSyncMetaRef(uid).set(patch, { merge: true });
}

async function saveFreshdeskClaim(uid: string, contactId: string): Promise<void> {
  const userRecord = await admin.auth().getUser(uid);
  const currentClaims = userRecord.customClaims || {};
  if (String(currentClaims.freshdesk_contact_id || '') === contactId) {
    return;
  }
  await admin.auth().setCustomUserClaims(uid, {
    ...currentClaims,
    freshdesk_contact_id: contactId,
  });
}

async function resolveOrCreateFreshdeskContact(uid: string): Promise<FreshdeskContact> {
  const userRecord = await admin.auth().getUser(uid);
  const claimId = sanitizeString(userRecord.customClaims?.freshdesk_contact_id, 64);
  if (claimId) {
    try {
      const contact = await freshdeskRequest<FreshdeskContact>(`/contacts/${encodeURIComponent(claimId)}`);
      if (contact?.id) return contact;
    } catch (err) {
      if (!(err instanceof FreshdeskHttpError && err.status === 404)) {
        throw err;
      }
    }
  }

  const meta = await getSyncMeta(uid);
  if (meta.contactId) {
    try {
      const contact = await freshdeskRequest<FreshdeskContact>(
        `/contacts/${encodeURIComponent(meta.contactId)}`
      );
      if (contact?.id) {
        await saveFreshdeskClaim(uid, String(contact.id));
        return contact;
      }
    } catch (err) {
      if (!(err instanceof FreshdeskHttpError && err.status === 404)) {
        throw err;
      }
    }
  }

  // Lookup by unique_external_id
  const byExternal = await freshdeskRequest<FreshdeskContact[]>(
    `/contacts?unique_external_id=${encodeURIComponent(uid)}`
  ).catch(() => [] as FreshdeskContact[]);
  if (Array.isArray(byExternal) && byExternal.length > 0 && byExternal[0]?.id) {
    const contact = byExternal[0];
    const contactId = String(contact.id);
    await Promise.all([
      saveFreshdeskClaim(uid, contactId),
      updateSyncMeta(uid, { contactId }),
    ]);
    return contact;
  }

  // Lookup by email
  if (userRecord.email) {
    const byEmail = await freshdeskRequest<FreshdeskContact[]>(
      `/contacts?email=${encodeURIComponent(userRecord.email)}`
    ).catch(() => [] as FreshdeskContact[]);
    if (Array.isArray(byEmail) && byEmail.length > 0 && byEmail[0]?.id) {
      const existing = byEmail[0];
      const contactId = String(existing.id);
      if (existing.unique_external_id !== uid) {
        await updateSyncMeta(uid, {
          contactId,
          lastSyncSource: 'firebase',
          lastSyncAtMs: Date.now(),
        });
        await freshdeskRequest(`/contacts/${existing.id}`, {
          method: 'PUT',
          body: { unique_external_id: uid },
        }).catch(() => undefined);
      }
      await saveFreshdeskClaim(uid, contactId);
      return existing;
    }
  }

  // Create new Freshdesk Contact
  const payload: Record<string, unknown> = {
    name: userRecord.displayName || userRecord.email?.split('@')[0] || 'StarYak Nutzer',
    unique_external_id: uid,
  };
  if (userRecord.email) payload.email = userRecord.email;
  if (userRecord.phoneNumber) payload.phone = userRecord.phoneNumber;

  let created: FreshdeskContact;
  try {
    created = await freshdeskRequest<FreshdeskContact>('/contacts', {
      method: 'POST',
      body: payload,
    });
  } catch (err) {
    // Handle race / duplicate contact conflict gracefully
    if (err instanceof FreshdeskHttpError && err.status === 409 && userRecord.email) {
      const fallback = await freshdeskRequest<FreshdeskContact[]>(
        `/contacts?email=${encodeURIComponent(userRecord.email)}`
      );
      if (!fallback[0]?.id) throw err;
      created = fallback[0];
    } else {
      throw err;
    }
  }

  const contactId = String(created.id);
  await Promise.all([
    saveFreshdeskClaim(uid, contactId),
    updateSyncMeta(uid, {
      contactId,
      lastSyncSource: 'firebase',
      lastSyncAtMs: Date.now(),
    }),
  ]);
  return created;
}

async function resolveCompanyName(companyId: number | null | undefined, fallback?: string): Promise<string> {
  if (!companyId) return fallback || '';
  try {
    const company = await freshdeskRequest<{ id: number; name?: string }>(`/companies/${companyId}`);
    return sanitizeString(company.name, 160) || fallback || '';
  } catch {
    return fallback || '';
  }
}

async function resolveOrCreateCompanyId(companyName: string): Promise<number | undefined> {
  const cleanName = sanitizeString(companyName, 160);
  if (!cleanName) return undefined;
  try {
    const matches = await freshdeskRequest<Array<{ id: number; name: string }>>(
      `/companies/autocomplete?name=${encodeURIComponent(cleanName)}`
    );
    const exact = matches.find(
      (c) => c.name?.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (exact?.id) return exact.id;

    const created = await freshdeskRequest<{ id: number }>('/companies', {
      method: 'POST',
      body: { name: cleanName },
    });
    return created?.id;
  } catch {
    return undefined;
  }
}

function mapContactToDto(
  contact: FreshdeskContact,
  companyName: string
): FreshdeskProfileDto {
  return {
    contactId: String(contact.id),
    name: sanitizeString(contact.name, 160),
    email: sanitizeString(contact.email, 200),
    phone: sanitizeString(contact.phone, 60),
    mobile: sanitizeString(contact.mobile, 60),
    company: sanitizeString(companyName, 160),
    jobTitle: sanitizeString(contact.job_title, 160),
    address: sanitizeString(contact.address, 400),
  };
}

// ---------------------------------------------------------------------------
// 1. onUserCreate: Automatische Freshdesk-Kontakt-Anlage bei Neuregistrierung
// ---------------------------------------------------------------------------

export const onUserCreate = functionsV1
  .region('europe-west1')
  .runWith({ secrets: [FRESHDESK_API_KEY, FRESHDESK_DOMAIN] })
  .auth.user()
  .onCreate(async (user) => {
    const contactPayload: Record<string, unknown> = {
      name: user.displayName || user.email?.split('@')[0] || 'StarYak Nutzer',
      unique_external_id: user.uid,
    };
    if (user.email) contactPayload.email = user.email;
    if (user.phoneNumber) contactPayload.phone = user.phoneNumber;

    let contactId = '';
    try {
      const created = await freshdeskRequest<FreshdeskContact>('/contacts', {
        method: 'POST',
        body: contactPayload,
      });
      contactId = String(created.id);
    } catch (err) {
      if (err instanceof FreshdeskHttpError && err.status === 409 && user.email) {
        const existing = await freshdeskRequest<FreshdeskContact[]>(
          `/contacts?email=${encodeURIComponent(user.email)}`
        );
        if (existing[0]?.id) {
          contactId = String(existing[0].id);
          await freshdeskRequest(`/contacts/${contactId}`, {
            method: 'PUT',
            body: {
              unique_external_id: user.uid,
              ...(user.displayName ? { name: user.displayName } : {}),
              ...(user.phoneNumber ? { phone: user.phoneNumber } : {}),
            },
          });
        }
      } else {
        throw err;
      }
    }

    if (contactId) {
      await Promise.all([
        saveFreshdeskClaim(user.uid, contactId),
        updateSyncMeta(user.uid, {
          contactId,
          lastSyncSource: 'firebase',
          lastSyncAtMs: Date.now(),
        }),
      ]);
    }
  });

// ---------------------------------------------------------------------------
// 2. onFreshdeskContactUpdated: Webhook für 2-Wege-Stammdaten-Sync (Freshdesk -> Firebase)
// ---------------------------------------------------------------------------

export const onFreshdeskContactUpdated = onRequest(
  {
    cors: false,
    secrets: [FRESHDESK_API_KEY, FRESHDESK_DOMAIN, FRESHDESK_WEBHOOK_SECRET],
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const providedSecret = extractWebhookSecret(req);
    const expectedSecret = FRESHDESK_WEBHOOK_SECRET.value().trim();
    if (!timingSafeSecretEquals(providedSecret, expectedSecret)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const rawBody = (req.body || {}) as Record<string, unknown>;
    const payload =
      (rawBody.freshdesk_webhook as Record<string, unknown> | undefined) ||
      (rawBody.contact as Record<string, unknown> | undefined) ||
      rawBody;

    const contactId = sanitizeString(
      payload.contact_id ?? payload.id ?? '',
      64
    );
    const uniqueExternalId = sanitizeString(payload.unique_external_id, 128);
    const incomingEmail = sanitizeString(payload.email, 200);
    const incomingName = sanitizeString(payload.name, 160);
    const incomingPhone = sanitizeString(payload.phone || payload.mobile, 60);

    let uid = uniqueExternalId;
    if (!uid && contactId) {
      const snap = await db
        .collectionGroup('support_sync')
        .where('contactId', '==', contactId)
        .limit(1)
        .get();
      if (!snap.empty) {
        uid = snap.docs[0].ref.parent.parent?.id || '';
      }
    }

    if (!uid && incomingEmail && EMAIL_REGEX.test(incomingEmail)) {
      const byEmail = await admin.auth().getUserByEmail(incomingEmail).catch(() => null);
      if (byEmail) uid = byEmail.uid;
    }

    if (!uid) {
      res.status(404).json({ error: 'Firebase user could not be resolved for Freshdesk contact' });
      return;
    }

    // Endlosschleifen-Schutz: Wenn Firebase gerade vor < 15s geschrieben hat, ignorieren
    const meta = await getSyncMeta(uid);
    if (
      meta.lastSyncSource === 'firebase' &&
      typeof meta.lastSyncAtMs === 'number' &&
      Date.now() - meta.lastSyncAtMs < ANTI_LOOP_WINDOW_MS
    ) {
      res.status(200).json({ ok: true, skipped: 'anti-loop-window' });
      return;
    }

    const userRecord = await admin.auth().getUser(uid);
    const authUpdate: admin.auth.UpdateRequest = {};

    if (incomingName && incomingName !== (userRecord.displayName || '')) {
      authUpdate.displayName = incomingName;
    }
    if (
      incomingEmail &&
      EMAIL_REGEX.test(incomingEmail) &&
      incomingEmail.toLowerCase() !== (userRecord.email || '').toLowerCase()
    ) {
      authUpdate.email = incomingEmail;
    }
    const e164Phone = toE164OrUndefined(incomingPhone);
    if (e164Phone && e164Phone !== (userRecord.phoneNumber || '')) {
      authUpdate.phoneNumber = e164Phone;
    }

    if (Object.keys(authUpdate).length > 0) {
      await admin.auth().updateUser(uid, authUpdate);
    }

    if (contactId) {
      await saveFreshdeskClaim(uid, contactId);
    }

    await updateSyncMeta(uid, {
      ...(contactId ? { contactId } : {}),
      lastSyncSource: 'freshdesk',
      lastSyncAtMs: Date.now(),
    });

    res.status(200).json({ ok: true, updatedFields: Object.keys(authUpdate) });
  }
);

// ---------------------------------------------------------------------------
// 3. Callable Functions: getMyProfile & updateMyProfile
// ---------------------------------------------------------------------------

export const getMyProfile = onCall(
  { cors: true, secrets: [FRESHDESK_API_KEY, FRESHDESK_DOMAIN] },
  async (request): Promise<FreshdeskProfileDto> => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Authentifizierung erforderlich.');
    }

    const contact = await resolveOrCreateFreshdeskContact(uid);
    const meta = await getSyncMeta(uid);
    const companyName = await resolveCompanyName(contact.company_id, meta.companyName);

    return mapContactToDto(contact, companyName);
  }
);

export const updateMyProfile = onCall(
  { cors: true, secrets: [FRESHDESK_API_KEY, FRESHDESK_DOMAIN] },
  async (request): Promise<FreshdeskProfileDto> => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Authentifizierung erforderlich.');
    }

    const data = (request.data || {}) as Record<string, unknown>;
    const name = sanitizeString(data.name, 160);
    const email = sanitizeString(data.email, 200);
    const phone = sanitizeString(data.phone, 60);
    const mobile = sanitizeString(data.mobile, 60);
    const company = sanitizeString(data.company, 160);
    const jobTitle = sanitizeString(data.jobTitle, 160);
    const address = sanitizeString(data.address, 400);

    if (email && !EMAIL_REGEX.test(email)) {
      throw new HttpsError('invalid-argument', 'Bitte eine gültige E-Mail-Adresse angeben.');
    }

    const contact = await resolveOrCreateFreshdeskContact(uid);
    const contactId = String(contact.id);

    // Anti-Loop Markierung setzen bevor Freshdesk aktualisiert wird
    await updateSyncMeta(uid, {
      contactId,
      companyName: company,
      lastSyncSource: 'firebase',
      lastSyncAtMs: Date.now(),
    });

    const fdPayload: Record<string, unknown> = {
      unique_external_id: uid,
    };
    if (name) fdPayload.name = name;
    if (email) fdPayload.email = email;
    fdPayload.phone = phone;
    fdPayload.mobile = mobile;
    fdPayload.job_title = jobTitle;
    fdPayload.address = address;

    if (company) {
      const companyId = await resolveOrCreateCompanyId(company);
      if (companyId) fdPayload.company_id = companyId;
    } else {
      fdPayload.company_id = null;
    }

    const updatedContact = await freshdeskRequest<FreshdeskContact>(
      `/contacts/${encodeURIComponent(contactId)}`,
      {
        method: 'PUT',
        body: fdPayload,
      }
    );

    // Firebase Auth Stammdaten ebenfalls konsistent halten
    const userRecord = await admin.auth().getUser(uid);
    const authPatch: admin.auth.UpdateRequest = {};
    if (name && name !== (userRecord.displayName || '')) {
      authPatch.displayName = name;
    }
    if (email && email.toLowerCase() !== (userRecord.email || '').toLowerCase()) {
      authPatch.email = email;
    }
    const validPhone = toE164OrUndefined(phone || mobile);
    if (validPhone && validPhone !== (userRecord.phoneNumber || '')) {
      authPatch.phoneNumber = validPhone;
    }
    if (Object.keys(authPatch).length > 0) {
      await admin.auth().updateUser(uid, authPatch);
    }

    const resolvedCompany = company || (await resolveCompanyName(updatedContact.company_id));
    return mapContactToDto(updatedContact, resolvedCompany);
  }
);

// ---------------------------------------------------------------------------
// 4. Chat Functions: sendChatMessageToFreshdesk, getChatHistory, onFreshdeskAgentReply
// ---------------------------------------------------------------------------

async function findOpenOrLatestTicketForContact(
  uid: string,
  contactId: string
): Promise<{ openTicket: FreshdeskTicket | null; latestTicket: FreshdeskTicket | null }> {
  const meta = await getSyncMeta(uid);
  if (meta.openTicketId) {
    try {
      const ticket = await freshdeskRequest<FreshdeskTicket>(`/tickets/${meta.openTicketId}`);
      if (ticket?.id) {
        const isOpenOrPending = ticket.status === 2 || ticket.status === 3;
        if (isOpenOrPending) {
          return { openTicket: ticket, latestTicket: ticket };
        }
      }
    } catch (err) {
      if (!(err instanceof FreshdeskHttpError && err.status === 404)) {
        throw err;
      }
    }
  }

  const tickets = await freshdeskRequest<FreshdeskTicket[]>(
    `/tickets?requester_id=${encodeURIComponent(contactId)}&order_by=updated_at&order_type=desc`
  ).catch(() => [] as FreshdeskTicket[]);

  if (!Array.isArray(tickets) || tickets.length === 0) {
    return { openTicket: null, latestTicket: null };
  }

  const openTicket = tickets.find((t) => t.status === 2 || t.status === 3) || null;
  if (openTicket?.id) {
    await updateSyncMeta(uid, { openTicketId: openTicket.id });
  }
  return { openTicket, latestTicket: openTicket || tickets[0] };
}

export const sendChatMessageToFreshdesk = onCall(
  { cors: true, secrets: [FRESHDESK_API_KEY, FRESHDESK_DOMAIN] },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Authentifizierung erforderlich.');
    }

    const rawMessage = (request.data as { message?: unknown } | undefined)?.message;
    const message = sanitizeString(rawMessage, 4000);
    if (!message) {
      throw new HttpsError('invalid-argument', 'Nachricht darf nicht leer sein.');
    }

    const contact = await resolveOrCreateFreshdeskContact(uid);
    const contactId = String(contact.id);
    const { openTicket } = await findOpenOrLatestTicketForContact(uid, contactId);
    const htmlBody = plainTextToSafeHtml(message);
    const nowMs = Date.now();

    if (openTicket?.id) {
      const reply = await freshdeskRequest<{ id?: number }>(
        `/tickets/${openTicket.id}/reply`,
        {
          method: 'POST',
          body: {
            body: htmlBody,
            user_id: Number(contact.id),
          },
        }
      );

      await updateSyncMeta(uid, {
        contactId,
        openTicketId: openTicket.id,
      });

      return {
        ticketId: openTicket.id,
        createdNewTicket: false,
        replyId: reply?.id ?? null,
        timestamp: nowMs,
      };
    }

    const createdTicket = await freshdeskRequest<FreshdeskTicket>('/tickets', {
      method: 'POST',
      body: {
        requester_id: Number(contact.id),
        subject: `StarYak Chat Support (${contact.name || contact.email || uid})`,
        description: htmlBody,
        status: 2, // Open
        priority: 1, // Low/Normal
        source: 2, // Portal / App
      },
    });

    await updateSyncMeta(uid, {
      contactId,
      openTicketId: createdTicket.id,
    });

    return {
      ticketId: createdTicket.id,
      createdNewTicket: true,
      replyId: null,
      timestamp: nowMs,
    };
  }
);

export const getChatHistory = onCall(
  { cors: true, secrets: [FRESHDESK_API_KEY, FRESHDESK_DOMAIN] },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError('unauthenticated', 'Authentifizierung erforderlich.');
    }

    const contact = await resolveOrCreateFreshdeskContact(uid);
    const contactId = String(contact.id);
    const { latestTicket } = await findOpenOrLatestTicketForContact(uid, contactId);

    if (!latestTicket?.id) {
      return {
        ticketId: null,
        status: null,
        messages: [],
      };
    }

    const fullTicket = await freshdeskRequest<FreshdeskTicket>(
      `/tickets/${latestTicket.id}?include=conversations`
    );

    const messages: Array<{
      id: string;
      senderName: string;
      isMe: boolean;
      text: string;
      timestamp: number;
    }> = [];

    const initialText = stripHtmlToPlainText(
      fullTicket.description_text || fullTicket.description || ''
    );
    if (initialText) {
      messages.push({
        id: `fd-ticket-${fullTicket.id}`,
        senderName: contact.name || 'Ich',
        isMe: true,
        text: initialText,
        timestamp: fullTicket.created_at ? Date.parse(fullTicket.created_at) : Date.now(),
      });
    }

    const conversations = Array.isArray(fullTicket.conversations)
      ? fullTicket.conversations
      : [];

    for (const conv of conversations) {
      if (conv.private) continue; // Interne Agenten-Notizen niemals an Nutzer ausliefern
      const text = stripHtmlToPlainText(conv.body_text || conv.body || '');
      if (!text) continue;
      const isMe =
        Boolean(conv.incoming) || Number(conv.user_id) === Number(contact.id);
      messages.push({
        id: `fd-conv-${conv.id}`,
        senderName: isMe ? contact.name || 'Ich' : 'StarYak Support',
        isMe,
        text,
        timestamp: conv.created_at ? Date.parse(conv.created_at) : Date.now(),
      });
    }

    messages.sort((a, b) => a.timestamp - b.timestamp);

    return {
      ticketId: fullTicket.id,
      status: fullTicket.status ?? null,
      messages,
    };
  }
);

export const onFreshdeskAgentReply = onRequest(
  {
    cors: false,
    secrets: [FRESHDESK_API_KEY, FRESHDESK_DOMAIN, FRESHDESK_WEBHOOK_SECRET],
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const providedSecret = extractWebhookSecret(req);
    const expectedSecret = FRESHDESK_WEBHOOK_SECRET.value().trim();
    if (!timingSafeSecretEquals(providedSecret, expectedSecret)) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const rawBody = (req.body || {}) as Record<string, unknown>;
    const payload =
      (rawBody.freshdesk_webhook as Record<string, unknown> | undefined) || rawBody;

    // Interne Notizen ignorieren
    if (payload.private === true || payload.private === 'true') {
      res.status(200).json({ ok: true, skipped: 'private-note' });
      return;
    }

    const ticketId = Number(payload.ticket_id || payload.id || 0);
    const rawReplyText = sanitizeString(
      payload.ticket_latest_public_comment ??
        payload.latest_public_comment ??
        payload.comment ??
        payload.body_text ??
        payload.body,
      8000
    );
    const cleanText = stripHtmlToPlainText(rawReplyText);
    if (!cleanText) {
      res.status(200).json({ ok: true, skipped: 'empty-reply' });
      return;
    }

    const agentName =
      sanitizeString(payload.ticket_agent_name || payload.agent_name, 120) ||
      'StarYak Support';

    let uid = sanitizeString(
      payload.unique_external_id || payload.requester_unique_external_id,
      128
    );

    if (!uid && ticketId > 0) {
      const byTicket = await db
        .collectionGroup('support_sync')
        .where('openTicketId', '==', ticketId)
        .limit(1)
        .get();
      if (!byTicket.empty) {
        uid = byTicket.docs[0].ref.parent.parent?.id || '';
      }
    }

    const requesterEmail = sanitizeString(
      payload.requester_email || payload.ticket_requester_email,
      200
    );
    if (!uid && requesterEmail && EMAIL_REGEX.test(requesterEmail)) {
      const userByEmail = await admin
        .auth()
        .getUserByEmail(requesterEmail)
        .catch(() => null);
      if (userByEmail) uid = userByEmail.uid;
    }

    if (!uid && ticketId > 0) {
      try {
        const ticket = await freshdeskRequest<FreshdeskTicket>(`/tickets/${ticketId}`);
        if (ticket.requester_id) {
          const contact = await freshdeskRequest<FreshdeskContact>(
            `/contacts/${ticket.requester_id}`
          );
          if (contact.unique_external_id) {
            uid = contact.unique_external_id;
          } else if (contact.email) {
            const userByContactEmail = await admin
              .auth()
              .getUserByEmail(contact.email)
              .catch(() => null);
            if (userByContactEmail) uid = userByContactEmail.uid;
          }
        }
      } catch {
        // Fallback lookup failed; handled below
      }
    }

    if (!uid) {
      res.status(404).json({ error: 'Target Firebase user not found for ticket reply' });
      return;
    }

    const messageId =
      sanitizeString(payload.conversation_id || payload.comment_id, 64) ||
      `fd-reply-${ticketId || 't'}-${Date.now()}`;

    await getLatestReplyRef(uid).set({
      messageId,
      ticketId,
      text: cleanText,
      agentName,
      timestamp: Date.now(),
    });

    res.status(200).json({ ok: true, uid, messageId });
  }
);

// ---------------------------------------------------------------------------
// 5. Scheduled Cloud Function: Automatische Löschung unbestätigter 13-15 Konten nach 7 Tagen
// ---------------------------------------------------------------------------
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const cleanupExpiredParentVerifications = onSchedule(
  {
    schedule: 'every 24 hours',
    region: 'europe-west1',
  },
  async () => {
    const now = Date.now();
    const cutoffMs = now - SEVEN_DAYS_MS;

    const pendingSnap = await db
      .collection('users')
      .where('accountStatus', 'in', ['wartet_auf_eltern', 'locked_pending_parent'])
      .limit(250)
      .get();

    for (const userDoc of pendingSnap.docs) {
      const data = userDoc.data() as {
        username?: string;
        parentTokenExpiresAt?: number;
        createdAt?: FirebaseFirestore.Timestamp;
      };
      const createdAtMs = data.createdAt ? data.createdAt.toMillis() : 0;
      const expiresAtMs =
        typeof data.parentTokenExpiresAt === 'number' && data.parentTokenExpiresAt > 0
          ? data.parentTokenExpiresAt
          : createdAtMs > 0
          ? createdAtMs + SEVEN_DAYS_MS
          : 0;

      if (!expiresAtMs || expiresAtMs > now) {
        continue;
      }

      const uid = userDoc.id;
      const username = typeof data.username === 'string' ? data.username.trim().toLowerCase() : '';

      if (username) {
        await db.collection('usernames').doc(username).delete().catch(() => {});
      }

      const tokenSnaps = await db
        .collection('parent_tokens')
        .where('userId', '==', uid)
        .get()
        .catch(() => null);
      if (tokenSnaps) {
        await Promise.all(tokenSnaps.docs.map((t) => t.ref.delete().catch(() => {})));
      }

      await db.recursiveDelete(userDoc.ref).catch(() => {});
      await admin.auth().deleteUser(uid).catch(() => {});
    }

    // Zusätzlich abgelaufene Token-Dokumente bereinigen
    const expiredTokensSnap = await db
      .collection('parent_tokens')
      .where('expiresAt', '<=', cutoffMs)
      .limit(250)
      .get()
      .catch(() => null);

    if (expiredTokensSnap) {
      await Promise.all(expiredTokensSnap.docs.map((t) => t.ref.delete().catch(() => {})));
    }
  }
);

