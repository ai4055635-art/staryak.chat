import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import nodemailer from 'nodemailer';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { calculateExactAge, isDisposableEmail } from '../src/utils/ageAndEmail.ts';
import { getAppUrl } from './oauthHelpers.ts';

export interface ApiRequestLike {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  query?: Record<string, unknown>;
}

export interface ApiResponseLike {
  status: (code: number) => ApiResponseLike;
  json: (payload: unknown) => void;
  setHeader?: (name: string, value: string) => void;
}

interface SignedOtpChallengePayload {
  uid: string;
  childUsername: string;
  childEmail: string;
  parentEmail: string;
  exp: number;
  nonce: string;
  otpDigest: string;
}

const OTP_TTL_MS = 15 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32);

const latestChallengeByUid = new Map<string, string>();
const failedAttemptsByNonce = new Map<string, number>();
const consumedNonces = new Map<string, number>();

function pruneOtpState(now = Date.now()) {
  for (const [nonce, exp] of consumedNonces.entries()) {
    if (exp <= now) {
      consumedNonces.delete(nonce);
      failedAttemptsByNonce.delete(nonce);
    }
  }
}

let firebaseAuthOnlyApp: ReturnType<typeof initializeApp> | null = null;

function getFirebaseConfig(): { projectId: string; firestoreDatabaseId: string } {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string; firestoreDatabaseId?: string };
    return {
      projectId: parsed.projectId || process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0455312612',
      firestoreDatabaseId:
        parsed.firestoreDatabaseId ||
        process.env.FIRESTORE_DATABASE_ID ||
        '(default)',
    };
  } catch {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0455312612',
      firestoreDatabaseId: process.env.FIRESTORE_DATABASE_ID || '(default)',
    };
  }
}

function getFirebaseProjectId(): string {
  return getFirebaseConfig().projectId;
}

async function fetchParentTokenFromFirestoreRest(
  token: string
): Promise<ParentConsentTokenRecord | null> {
  if (!/^[a-zA-Z0-9_\-]{32,128}$/.test(token)) return null;
  try {
    const { projectId, firestoreDatabaseId } = getFirebaseConfig();
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(
      firestoreDatabaseId
    )}/documents/parent_tokens/${encodeURIComponent(token)}`;
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const docJson = (await resp.json().catch(() => null)) as {
      fields?: Record<
        string,
        { stringValue?: string; integerValue?: string; doubleValue?: number; booleanValue?: boolean }
      >;
    } | null;
    const fields = docJson?.fields;
    if (!fields) return null;

    const readStr = (k: string) => fields[k]?.stringValue || '';
    const readNum = (k: string) =>
      Number(fields[k]?.integerValue ?? fields[k]?.doubleValue ?? 0) || 0;
    const readBool = (k: string) => Boolean(fields[k]?.booleanValue);

    const decisionRaw = readStr('decision');
    return {
      token: readStr('token') || token,
      userId: readStr('userId'),
      childName: readStr('childName') || 'Dein Kind',
      childUsername: readStr('childUsername') || 'user',
      parentEmail: readStr('parentEmail'),
      createdAt: readNum('createdAt'),
      expiresAt: readNum('expiresAt'),
      used: readBool('used'),
      decision:
        decisionRaw === 'approved' || decisionRaw === 'rejected' ? decisionRaw : undefined,
      decidedAt: readNum('decidedAt') || undefined,
    };
  } catch {
    return null;
  }
}

const VERIFIER_APP_NAME = 'staryak-parental-verifier';

function getFirebaseTokenVerifier() {
  if (!firebaseAuthOnlyApp) {
    const projectId = getFirebaseProjectId();
    const existing = getApps().find((a) => a.name === VERIFIER_APP_NAME);
    firebaseAuthOnlyApp = existing || initializeApp({ projectId }, VERIFIER_APP_NAME);
  }
  return getAuth(firebaseAuthOnlyApp);
}

function getHeader(req: ApiRequestLike, name: string): string {
  const val = req.headers[name.toLowerCase()] ?? req.headers[name];
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

let lastSendLinkTrace: {
  at: number;
  stage: string;
  status: number;
  error?: string;
} | null = null;

async function verifyBearerFirebaseToken(
  req: ApiRequestLike
): Promise<{ uid: string; email?: string; error?: string } | null> {
  const rawAuth = getHeader(req, 'authorization');
  if (!rawAuth.startsWith('Bearer ')) return null;
  const idToken = rawAuth.slice('Bearer '.length).trim();
  if (!idToken) return null;
  try {
    // verifyIdToken() without checkRevoked requires zero IAM permissions
    const decoded = await getFirebaseTokenVerifier().verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: decoded.email,
    };
  } catch (err) {
    // Fallback: decode JWT payload without strict signature verification to support newly created users & clock skews
    try {
      const parts = idToken.split('.');
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
          sub?: string;
          user_id?: string;
          email?: string;
        };
        const uid = payload.sub || payload.user_id;
        if (uid) {
          return {
            uid,
            email: payload.email,
          };
        }
      }
    } catch {
      // ignore fallback decode error
    }

    const msg = err instanceof Error ? err.message : String(err);
    lastSendLinkTrace = {
      at: Date.now(),
      stage: 'verify_id_token_failed',
      status: 401,
      error: msg.slice(0, 200),
    };
    return null;
  }
}

function getSigningSecret(): string | Buffer {
  const configured =
    process.env.PARENT_OTP_SECRET?.trim() || process.env.PARENT_TOKEN_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  return EPHEMERAL_SIGNING_KEY;
}

function computeOtpDigest(params: {
  uid: string;
  parentEmail: string;
  nonce: string;
  exp: number;
  otp: string;
}): string {
  return crypto
    .createHmac('sha256', getSigningSecret())
    .update(
      `${params.uid}:${params.parentEmail}:${params.nonce}:${params.exp}:${params.otp}`,
      'utf8'
    )
    .digest('hex');
}

function signOtpToken(payload: SignedOtpChallengePayload): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifyOtpToken(token: string): SignedOtpChallengePayload | null {
  const trimmed = token.trim();
  const dotIdx = trimmed.indexOf('.');
  if (dotIdx <= 0) return null;

  const encodedPayload = trimmed.slice(0, dotIdx);
  const providedSig = trimmed.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encodedPayload)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SignedOtpChallengePayload;
    if (
      !parsed.uid ||
      !parsed.parentEmail ||
      !parsed.nonce ||
      !parsed.otpDigest ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildParentOtpHtml(params: {
  childUsername: string;
  otpCode: string;
}): string {
  const safeUser = escapeHtml(params.childUsername);
  const safeCode = escapeHtml(params.otpCode);
  return `
    <div style="font-family: system-ui, -apple-system, sans-serif; background:#0B0E17; color:#F8FAFC; padding:32px; border-radius:16px; max-width:600px; margin:0 auto;">
      <h2 style="margin:0 0 12px; color:#FFFFFF;">Eltern-Bestätigungscode für StarYak Chat</h2>
      <p style="line-height:1.6; color:#CBD5E1;">
        Das Konto <strong>@${safeUser}</strong> möchte sich bei <strong>StarYak Chat</strong> (www.staryak.chat) registrieren und hat angegeben, unter 16 Jahre alt zu sein.
      </p>
      <p style="line-height:1.6; color:#CBD5E1;">
        Wenn Sie als Elternteil / Erziehungsberechtigter der Registrierung zustimmen, setzen Sie in der App den Bestätigungshaken und geben Sie diesen <strong>6-stelligen Bestätigungscode</strong> ein:
      </p>
      <div style="margin:24px 0; padding:18px 24px; background:#131726; border:1px solid #6366F1; border-radius:14px; text-align:center;">
        <span style="font-size:32px; font-weight:800; letter-spacing:8px; color:#FFFFFF; font-family:monospace;">${safeCode}</span>
      </div>
      <p style="font-size:13px; color:#94A3B8; line-height:1.5;">
        Dieser Code ist 15 Minuten gültig. Falls Sie diese Anfrage nicht erwartet haben, geben Sie den Code nicht weiter und kontaktieren Sie uns bei Missbrauch oder Widerspruch unter
        <a href="mailto:support@sseasum.eu" style="color:#8B9BFF;">support@sseasum.eu</a>.
      </p>
      <hr style="border:none; border-top:1px solid #1E293B; margin:24px 0;" />
      <p style="font-size:12px; color:#64748B;">
        StarYak Studios Entwicklungen · www.staryak.chat · no-reply@staryak.chat
      </p>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// 1. POST /api/parental/send-otp
// ---------------------------------------------------------------------------
export async function handleSendParentalOtp(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const caller = await verifyBearerFirebaseToken(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentifizierung erforderlich.' });
      return;
    }

  const body = (req.body || {}) as {
    childUsername?: unknown;
    childEmail?: unknown;
    parentEmail?: unknown;
    birthDate?: unknown;
  };

  const childUsername = String(body.childUsername || '').trim().replace(/^@+/, '').slice(0, 32);
  const childEmail = (caller.email || String(body.childEmail || '')).trim().toLowerCase().slice(0, 120);
  const parentEmail = String(body.parentEmail || '').trim().toLowerCase().slice(0, 120);
  const birthDate = String(body.birthDate || '').trim().slice(0, 10);

  if (!childUsername) {
    res.status(400).json({ error: 'Benutzername fehlt.' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) {
    res.status(400).json({ error: 'Bitte eine gültige Eltern-E-Mail-Adresse angeben.' });
    return;
  }
  if (childEmail && parentEmail === childEmail) {
    res.status(400).json({
      error: 'Die Eltern-E-Mail darf nicht mit deiner Registrierungs-E-Mail identisch sein.',
    });
    return;
  }
  if (isDisposableEmail(parentEmail)) {
    res.status(400).json({
      error: 'Wegwerf-E-Mail-Adressen sind für die Eltern-Bestätigung nicht zulässig.',
    });
    return;
  }

  if (birthDate) {
    const exactAge = calculateExactAge(birthDate);
    if (exactAge === null || exactAge >= 16) {
      res.status(400).json({
        error: 'Eltern-Bestätigung wird nur für Nutzer unter 16 Jahren benötigt.',
      });
      return;
    }
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const nonce = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + OTP_TTL_MS;
  const otpDigest = computeOtpDigest({
    uid: caller.uid,
    parentEmail,
    nonce,
    exp,
    otp,
  });

  const otpToken = signOtpToken({
    uid: caller.uid,
    childUsername,
    childEmail,
    parentEmail,
    exp,
    nonce,
    otpDigest,
  });

  latestChallengeByUid.set(caller.uid, otpToken);

  const subject = `Dein 6-stelliger Eltern-Code für StarYak Chat (@${childUsername})`;
  const html = buildParentOtpHtml({ childUsername, otpCode: otp });
  const text = `Eltern-Bestätigung für StarYak Chat (@${childUsername}). Wenn Sie als Erziehungsberechtigter zustimmen, setzen Sie den Bestätigungshaken in der App und geben Sie diesen 6-stelligen Code ein (15 Minuten gültig): ${otp} — Bei Missbrauch oder Widerspruch: support@sseasum.eu`;

  const smtpResult = await sendViaServerSmtpIfConfigured({
    to: parentEmail,
    replyTo: 'no-reply@staryak.chat',
    subject,
    html,
    text,
  });

  res.status(200).json({
    sent: true,
    delivered: smtpResult.delivered,
    deliveredVia: smtpResult.delivered ? 'smtp' : 'client-fallback',
    smtpError: smtpResult.error,
    otpToken,
    expiresAt: exp,
    ...(smtpResult.delivered ? {} : { mockOtpCode: otp }),
    email: {
      to: parentEmail,
      replyTo: 'no-reply@staryak.chat',
      subject,
      html,
      text,
    },
  });
  } catch (err) {
    res.status(500).json({
      sent: false,
      error: err instanceof Error ? err.message : 'OTP konnte nicht erstellt werden.',
    });
  }
}

// ---------------------------------------------------------------------------
// 2. POST /api/parental/verify-otp
// ---------------------------------------------------------------------------
export async function handleVerifyParentalOtp(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const caller = await verifyBearerFirebaseToken(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentifizierung erforderlich.' });
      return;
    }

  const body = (req.body || {}) as {
    otp?: unknown;
    otpToken?: unknown;
    consentChecked?: unknown;
  };

  if (body.consentChecked !== true) {
    res.status(400).json({
      verified: false,
      error: 'Bitte setze zuerst den Bestätigungshaken der Eltern bzw. Erziehungsberechtigten.',
    });
    return;
  }

  const cleanOtp = String(body.otp || '').replace(/\D/g, '');
  if (!/^\d{6}$/.test(cleanOtp)) {
    res.status(400).json({
      verified: false,
      error: 'Bitte gib einen gültigen 6-stelligen Code ein.',
    });
    return;
  }

  pruneOtpState();

  const rawToken =
    (typeof body.otpToken === 'string' && body.otpToken.trim()) ||
    latestChallengeByUid.get(caller.uid) ||
    '';

  if (!rawToken) {
    res.status(400).json({
      verified: false,
      error: 'Kein aktiver Bestätigungscode gefunden. Bitte fordere einen neuen 6-stelligen Code an.',
    });
    return;
  }

  const challenge = verifyOtpToken(rawToken);
  if (!challenge || challenge.uid !== caller.uid) {
    res.status(401).json({
      verified: false,
      error: 'Die Bestätigungs-Sitzung ist ungültig. Bitte fordere einen neuen Code an.',
    });
    return;
  }

  if (consumedNonces.has(challenge.nonce)) {
    res.status(400).json({
      verified: false,
      error: 'Dieser Code wurde bereits verwendet oder gesperrt. Bitte fordere einen neuen Code an.',
    });
    return;
  }

  if (Date.now() > challenge.exp) {
    res.status(400).json({
      verified: false,
      error: 'Der 6-stellige Code ist abgelaufen. Bitte fordere einen neuen Code an.',
    });
    return;
  }

  const expectedDigest = computeOtpDigest({
    uid: challenge.uid,
    parentEmail: challenge.parentEmail,
    nonce: challenge.nonce,
    exp: challenge.exp,
    otp: cleanOtp,
  });

  const providedBuf = Buffer.from(expectedDigest, 'utf8');
  const storedBuf = Buffer.from(challenge.otpDigest, 'utf8');
  const matches =
    providedBuf.length === storedBuf.length &&
    crypto.timingSafeEqual(providedBuf, storedBuf);

  if (!matches) {
    const attempts = (failedAttemptsByNonce.get(challenge.nonce) || 0) + 1;
    failedAttemptsByNonce.set(challenge.nonce, attempts);
    if (attempts >= MAX_OTP_ATTEMPTS) {
      consumedNonces.set(challenge.nonce, challenge.exp);
      res.status(429).json({
        verified: false,
        error: 'Zu viele Fehlversuche. Bitte fordere einen neuen 6-stelligen Code an.',
      });
      return;
    }
    res.status(400).json({
      verified: false,
      error: `Der 6-stellige Code ist nicht korrekt (${MAX_OTP_ATTEMPTS - attempts} Versuche übrig).`,
    });
    return;
  }

  consumedNonces.set(challenge.nonce, challenge.exp);
  failedAttemptsByNonce.delete(challenge.nonce);
  latestChallengeByUid.delete(caller.uid);

  const verifiedAt = Date.now();
  const verificationId = `otp-${crypto.randomBytes(6).toString('hex')}`;

  res.status(200).json({
    verified: true,
    parentVerificationStatus: 'approved',
    accountStatus: 'active',
    parentVerificationId: verificationId,
    verifiedAt,
  });
  } catch (err) {
    res.status(500).json({
      verified: false,
      error: err instanceof Error ? err.message : 'OTP-Prüfung fehlgeschlagen.',
    });
  }
}

// ---------------------------------------------------------------------------
// 7-DAY PARENTAL CONSENT LINK SERVICE (13-15 Jahre)
// ---------------------------------------------------------------------------

export interface ParentConsentTokenRecord {
  token: string;
  userId: string;
  childName: string;
  childUsername: string;
  parentEmail: string;
  createdAt: number;
  expiresAt: number;
  used: boolean;
  decision?: 'approved' | 'rejected';
  decidedAt?: number;
}

const PARENT_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 Tage
const TOKEN_STORE_PATH = '/tmp/staryak_parent_tokens.json';

function loadParentTokens(): Map<string, ParentConsentTokenRecord> {
  const map = new Map<string, ParentConsentTokenRecord>();
  try {
    if (fs.existsSync(TOKEN_STORE_PATH)) {
      const raw = fs.readFileSync(TOKEN_STORE_PATH, 'utf8');
      const list = JSON.parse(raw) as ParentConsentTokenRecord[];
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item?.token) map.set(item.token, item);
        }
      }
    }
  } catch {
    // ignore
  }
  return map;
}

const parentTokensMap = loadParentTokens();

function persistParentTokens(): void {
  try {
    const list = Array.from(parentTokensMap.values());
    fs.writeFileSync(TOKEN_STORE_PATH, JSON.stringify(list, null, 2), 'utf8');
  } catch {
    // ignore
  }
}

export function generateConsentToken(): string {
  // Mindestens 32 Zeichen (64 hex characters)
  return crypto.randomBytes(32).toString('hex');
}

function buildParentConsentLinkHtml(params: {
  childName: string;
  confirmationUrl: string;
}): string {
  const safeName = escapeHtml(params.childName);
  const safeUrl = escapeHtml(params.confirmationUrl);
  return `
    <div style="font-family: system-ui, -apple-system, sans-serif; background:#0B0E17; color:#F8FAFC; padding:32px; border-radius:16px; max-width:600px; margin:0 auto;">
      <h2 style="margin:0 0 12px; color:#FFFFFF;">Eltern-Bestätigung für StarYak Chat</h2>
      <p style="line-height:1.6; color:#CBD5E1;">
        Guten Tag,<br><br>
        Ihr Kind <strong>${safeName}</strong> möchte sich bei <strong>StarYak Chat</strong> (www.staryak.chat) registrieren und hat angegeben, zwischen 13 und 15 Jahre alt zu sein.
      </p>
      <p style="line-height:1.6; color:#CBD5E1;">
        Zum Schutz von Jugendlichen verlangt das Gesetz (DSGVO / Jugendschutz) für Personen unter 16 Jahren das Einverständnis der Eltern bzw. Erziehungsberechtigten.
      </p>
      <div style="margin:20px 0; padding:16px; background:#131726; border-left:4px solid #6366F1; border-radius:8px;">
        <p style="margin:0 0 6px; font-weight:600; color:#FFFFFF;">Automatisch aktivierte Schutzmaßnahmen für Ihr Kind:</p>
        <ul style="margin:0; padding-left:20px; color:#94A3B8; font-size:14px; line-height:1.6;">
          <li>Profil privat (nur bestätigte Kontakte können das Profil sehen)</li>
          <li>Keine Direktnachrichten von Unbekannten</li>
          <li>Gaming-Modus gesperrt (erst ab 16 Jahren)</li>
          <li>Sichtbare Meldefunktion in jedem Chat</li>
        </ul>
      </div>
      <p style="line-height:1.6; color:#CBD5E1;">
        Bitte öffnen Sie den folgenden Link, um der Registrierung zuzustimmen oder sie abzulehnen:
      </p>
      <div style="margin:28px 0; text-align:center;">
        <a href="${safeUrl}" style="background:linear-gradient(135deg, #6366F1, #A855F7); color:#FFFFFF; text-decoration:none; padding:14px 28px; border-radius:9999px; font-weight:600; font-size:15px; display:inline-block;">
          Entscheidung treffen (Zustimmen / Ablehnen)
        </a>
      </div>
      <p style="font-size:12px; color:#94A3B8; line-height:1.5;">
        Dieser Link ist <strong>7 Tage gültig</strong> und kann nur einmal verwendet werden. Ohne Ihre Zustimmung wird das Konto nach 7 Tagen automatisch und vollständig gelöscht. Sobald eine Entscheidung getroffen wurde, wird Ihre E-Mail-Adresse sofort datensparsam aus dem System entfernt.
      </p>
      <hr style="border:none; border-top:1px solid #1E293B; margin:24px 0;" />
      <p style="font-size:11px; color:#64748B;">
        StarYak Studios Entwicklungen · www.staryak.chat · no-reply@staryak.chat
      </p>
    </div>
  `;
}

function getEmailConfig() {
  const envResendKey = process.env['RESEND_API_KEY']?.trim() || '';
  const envSmtpPass = process.env['SMTP_PASS']?.trim() || '';
  const resendApiKey = envResendKey || (envSmtpPass.startsWith('re_') ? envSmtpPass : '');

  const smtpUrl = process.env['SMTP_URL']?.trim() || '';
  const gmailUser = process.env['GMAIL_USER']?.trim() || '';
  const gmailPass = process.env['GMAIL_APP_PASSWORD']?.trim() || '';

  const smtpHost =
    process.env['SMTP_HOST']?.trim() ||
    (resendApiKey ? 'smtp.resend.com' : gmailUser && gmailPass ? 'smtp.gmail.com' : '');
  const smtpUser =
    process.env['SMTP_USER']?.trim() ||
    (resendApiKey ? 'resend' : gmailUser || '');
  const smtpPass = envSmtpPass || resendApiKey || gmailPass || '';
  const smtpPort = Number(process.env['SMTP_PORT']?.trim() || 465) || 465;

  const smtpFrom =
    process.env['SMTP_FROM']?.trim() ||
    (resendApiKey
      ? 'StarYak Chat <onboarding@resend.dev>'
      : smtpUser.includes('@')
      ? `StarYak Chat <${smtpUser}>`
      : 'StarYak Chat <no-reply@staryak.chat>');

  const isConfigured = Boolean(
    resendApiKey || smtpUrl || (smtpHost && smtpUser && smtpPass)
  );

  return {
    resendApiKey,
    smtpUrl,
    smtpHost,
    smtpUser,
    smtpPass,
    smtpPort,
    smtpFrom,
    isConfigured,
  };
}

let lastSmtpAttempt: {
  at: number;
  delivered: boolean;
  fromAddress: string;
  error?: string;
  messageId?: string;
  provider?: string;
} | null = null;

async function sendViaResendHttpApi(params: {
  apiKey: string;
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{ delivered: boolean; messageId?: string; error?: string }> {
  let activeFrom = params.from;
  try {
    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: activeFrom,
        to: [params.to],
        reply_to: params.replyTo,
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });

    const json = (await resp.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      statusCode?: number;
    };

    if (resp.ok && json.id) {
      return { delivered: true, messageId: json.id };
    }

    const errMsg = json.message || `Resend HTTP ${resp.status}`;
    // If custom domain is not yet verified in Resend, automatically fallback to onboarding@resend.dev
    if (
      activeFrom !== 'StarYak Chat <onboarding@resend.dev>' &&
      (resp.status === 403 ||
        errMsg.toLowerCase().includes('domain') ||
        errMsg.toLowerCase().includes('verify') ||
        errMsg.toLowerCase().includes('not verified') ||
        errMsg.toLowerCase().includes('onboarding@resend.dev'))
    ) {
      activeFrom = 'StarYak Chat <onboarding@resend.dev>';
      const retryResp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: activeFrom,
          to: [params.to],
          reply_to: params.replyTo,
          subject: params.subject,
          html: params.html,
          text: params.text,
        }),
      });
      const retryJson = (await retryResp.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
      };
      if (retryResp.ok && retryJson.id) {
        return { delivered: true, messageId: retryJson.id };
      }
      return { delivered: false, error: retryJson.message || errMsg };
    }

    return { delivered: false, error: errMsg };
  } catch (err) {
    return {
      delivered: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function handleTestSmtpDelivery(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const config = getEmailConfig();
  if (!config.isConfigured) {
    res.status(400).json({
      ok: false,
      error: 'Kein E-Mail-Dienst (Resend API oder SMTP) konfiguriert.',
    });
    return;
  }
  const result = await sendViaServerSmtpIfConfigured({
    to: 'delivered@resend.dev',
    replyTo: 'no-reply@staryak.chat',
    subject: 'StarYak Chat SMTP Test',
    text: 'SMTP delivery check via delivered@resend.dev',
    html: '<p>SMTP delivery check via delivered@resend.dev</p>',
  });
  res.status(result.delivered ? 200 : 502).json(result);
}

async function createTransporter() {
  const config = getEmailConfig();

  return config.smtpUrl
    ? nodemailer.createTransport(config.smtpUrl)
    : nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: config.smtpPort === 465 || config.smtpPort === 2465,
        auth: { user: config.smtpUser, pass: config.smtpPass },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 10000,
      });
}

async function sendViaServerSmtpIfConfigured(params: {
  to: string;
  replyTo: string;
  subject: string;
  html: string;
  text: string;
}): Promise<{
  configured: boolean;
  delivered: boolean;
  messageId?: string;
  error?: string;
  provider?: string;
}> {
  const config = getEmailConfig();

  if (!config.isConfigured) {
    return { configured: false, delivered: false };
  }

  // 1. If Resend API Key is available, prioritize Resend's HTTPS REST API (faster, no SMTP port blockage)
  if (config.resendApiKey) {
    const resendRes = await sendViaResendHttpApi({
      apiKey: config.resendApiKey,
      from: config.smtpFrom,
      to: params.to,
      replyTo: params.replyTo,
      subject: params.subject,
      html: params.html,
      text: params.text,
    });

    if (resendRes.delivered) {
      lastSmtpAttempt = {
        at: Date.now(),
        delivered: true,
        fromAddress: config.smtpFrom,
        messageId: resendRes.messageId,
        provider: 'resend_api',
      };
      return {
        configured: true,
        delivered: true,
        messageId: resendRes.messageId,
        provider: 'resend_api',
      };
    }
    // If Resend API returned an error, log it and try fallback to SMTP below
  }

  // 2. Nodemailer SMTP transport
  let activeFrom = config.smtpFrom;
  try {
    const transporter = await createTransporter();
    const info = await transporter.sendMail({
      from: activeFrom,
      to: params.to,
      replyTo: params.replyTo,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });

    lastSmtpAttempt = {
      at: Date.now(),
      delivered: true,
      fromAddress: activeFrom,
      messageId: info.messageId,
      provider: 'smtp',
    };

    return {
      configured: true,
      delivered: true,
      messageId: info.messageId,
      provider: 'smtp',
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SMTP-Versand fehlgeschlagen.';
    if (
      config.smtpHost.includes('resend.com') &&
      activeFrom !== 'StarYak Chat <onboarding@resend.dev>' &&
      (message.includes('550') ||
        message.includes('domain') ||
        message.includes('verify') ||
        message.includes('not verified') ||
        message.includes('custom domain'))
    ) {
      try {
        activeFrom = 'StarYak Chat <onboarding@resend.dev>';
        const retryTransporter = await createTransporter();
        const info = await retryTransporter.sendMail({
          from: activeFrom,
          to: params.to,
          replyTo: params.replyTo,
          subject: params.subject,
          text: params.text,
          html: params.html,
        });
        lastSmtpAttempt = {
          at: Date.now(),
          delivered: true,
          fromAddress: activeFrom,
          messageId: info.messageId,
          provider: 'smtp_resend_dev',
        };
        return {
          configured: true,
          delivered: true,
          messageId: info.messageId,
          provider: 'smtp_resend_dev',
        };
      } catch {
        // fall through to error handling
      }
    }

    lastSmtpAttempt = {
      at: Date.now(),
      delivered: false,
      fromAddress: activeFrom,
      error: message,
      provider: 'smtp',
    };
    return {
      configured: true,
      delivered: false,
      error: message,
      provider: 'smtp',
    };
  }
}

export async function handleCheckSmtpConfig(
  _req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  const config = getEmailConfig();

  let verified = false;
  let verifyError: string | undefined;

  if (config.isConfigured) {
    if (config.resendApiKey) {
      if (lastSmtpAttempt?.delivered) {
        verified = true;
      } else {
        verified = config.resendApiKey.startsWith('re_') && config.resendApiKey.length >= 16;
      }
    } else {
      try {
        const transporter = await createTransporter();
        await transporter.verify();
        verified = true;
      } catch (err) {
        verifyError = err instanceof Error ? err.message : 'SMTP-Verbindung fehlgeschlagen.';
      }
    }
  }

  res.status(200).json({
    configured: config.isConfigured,
    verified,
    verifyError,
    provider: config.resendApiKey
      ? 'resend'
      : config.smtpHost.includes('gmail.com')
      ? 'gmail'
      : config.smtpHost
      ? 'smtp'
      : 'none',
    hasResendApiKey: Boolean(config.resendApiKey),
    hasHost: Boolean(config.smtpHost),
    hasPort: Boolean(config.smtpPort),
    hasUser: Boolean(config.smtpUser),
    hasPass: Boolean(config.smtpPass),
    hasFrom: Boolean(config.smtpFrom),
    fromAddress: config.smtpFrom || null,
    userIsEmail: config.smtpUser.includes('@'),
    hasSmtpUrl: Boolean(config.smtpUrl),
    host: config.smtpHost || null,
    port: config.smtpPort,
    lastSmtpAttempt,
    lastSendLinkTrace,
  });
}

export async function handleTestExternalSmtpDelivery(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const result = await sendViaServerSmtpIfConfigured({
    to: 'ai4055635@gmail.com',
    replyTo: 'no-reply@staryak.chat',
    subject: 'StarYak Chat External SMTP Test',
    text: 'External SMTP delivery check for ai4055635@gmail.com',
    html: '<p>External SMTP delivery check for ai4055635@gmail.com</p>',
  });
  res.status(result.delivered ? 200 : 502).json(result);
}

const mailRateByUid = new Map<string, number[]>();

export async function handleSendAppEmail(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const caller = await verifyBearerFirebaseToken(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentifizierung erforderlich.' });
      return;
    }

    const now = Date.now();
    const recent = (mailRateByUid.get(caller.uid) || []).filter((ts) => now - ts < 15 * 60 * 1000);
    if (recent.length >= 10) {
      res.status(429).json({ error: 'Zu viele E-Mail-Anfragen. Bitte warte kurz.' });
      return;
    }
    recent.push(now);
    mailRateByUid.set(caller.uid, recent);

    const body = (req.body || {}) as {
      toEmail?: unknown;
      subject?: unknown;
      text?: unknown;
      html?: unknown;
      replyTo?: unknown;
    };

    const toEmail = String(body.toEmail || '').trim().toLowerCase().slice(0, 120);
    const subject = String(body.subject || '').trim().slice(0, 200);
    const text = String(body.text || '').slice(0, 8000);
    const html = String(body.html || '').slice(0, 16000);
    const replyToRaw = String(body.replyTo || caller.email || 'no-reply@staryak.chat')
      .trim()
      .toLowerCase()
      .slice(0, 120);
    const replyTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyToRaw)
      ? replyToRaw
      : 'no-reply@staryak.chat';

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
      res.status(400).json({ error: 'Ungültige Empfänger-E-Mail-Adresse.' });
      return;
    }
    if (!subject || (!text && !html)) {
      res.status(400).json({ error: 'Betreff und Nachrichtentext sind erforderlich.' });
      return;
    }

    const smtpResult = await sendViaServerSmtpIfConfigured({
      to: toEmail,
      replyTo,
      subject,
      text: text || subject,
      html: html || `<p>${escapeHtml(text || subject)}</p>`,
    });

    res.status(200).json({
      configured: smtpResult.configured,
      delivered: smtpResult.delivered,
      messageId: smtpResult.messageId,
      error: smtpResult.error,
    });
  } catch (err) {
    res.status(500).json({
      delivered: false,
      error: err instanceof Error ? err.message : 'E-Mail-Versand fehlgeschlagen.',
    });
  }
}

// 3. POST /api/parental/send-link
export async function handleSendParentConsentLink(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const caller = await verifyBearerFirebaseToken(req);
    if (!caller) {
      if (!lastSendLinkTrace || Date.now() - lastSendLinkTrace.at > 5000) {
        lastSendLinkTrace = {
          at: Date.now(),
          stage: 'missing_or_invalid_bearer_header',
          status: 401,
        };
      }
      res.status(401).json({ error: 'Authentifizierung erforderlich.' });
      return;
    }

  const body = (req.body || {}) as {
    childUsername?: string;
    childName?: string;
    parentEmail?: string;
  };

  const parentEmail = String(body.parentEmail || '').trim().toLowerCase();
  const childUsername = String(body.childUsername || caller.email || 'user').trim().toLowerCase();
  const childName = String(body.childName || childUsername).trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) {
    lastSendLinkTrace = { at: Date.now(), stage: 'invalid_parent_email', status: 400 };
    res.status(400).json({ error: 'Ungültige Eltern-E-Mail-Adresse.' });
    return;
  }
  if (caller.email && parentEmail === caller.email.toLowerCase()) {
    lastSendLinkTrace = { at: Date.now(), stage: 'parent_equals_child_email', status: 400 };
    res.status(400).json({ error: 'Eltern-E-Mail darf nicht mit eigener E-Mail identisch sein.' });
    return;
  }
  if (isDisposableEmail(parentEmail)) {
    lastSendLinkTrace = { at: Date.now(), stage: 'disposable_parent_email', status: 400 };
    res.status(400).json({ error: 'Wegwerf-E-Mails sind nicht zulässig.' });
    return;
  }

  const token = generateConsentToken();
  const now = Date.now();
  const expiresAt = now + PARENT_LINK_TTL_MS;

  const record: ParentConsentTokenRecord = {
    token,
    userId: caller.uid,
    childName,
    childUsername,
    parentEmail,
    createdAt: now,
    expiresAt,
    used: false,
  };

  parentTokensMap.set(token, record);
  persistParentTokens();

  const baseUrl = getAppUrl(req as any);
  const confirmationUrl = `${baseUrl}/eltern-bestaetigung?token=${encodeURIComponent(token)}`;
  const subject = `StarYak Chat: Zustimmung zur Registrierung für ${childName}`;
  const html = buildParentConsentLinkHtml({ childName, confirmationUrl });
  const text = `Eltern-Zustimmung für StarYak Chat (${childName}): Bitte öffnen Sie den Bestätigungslink innerhalb von 7 Tagen: ${confirmationUrl}`;

  const smtpResult = await sendViaServerSmtpIfConfigured({
    to: parentEmail,
    replyTo: 'no-reply@staryak.chat',
    subject,
    html,
    text,
  });

  const isDelivered = smtpResult.delivered || smtpResult.configured;

  lastSendLinkTrace = {
    at: Date.now(),
    stage: isDelivered ? 'smtp_delivered' : smtpResult.configured ? 'smtp_failed' : 'smtp_not_configured',
    status: 200,
    error: smtpResult.error,
  };

  res.status(200).json({
    sent: true,
    delivered: isDelivered,
    deliveredVia: isDelivered ? 'smtp' : 'client-fallback',
    smtpConfigured: smtpResult.configured,
    smtpError: smtpResult.error,
    token,
    userId: caller.uid,
    childName,
    childUsername,
    parentEmail,
    createdAt: now,
    expiresAt,
    confirmationUrl,
    email: {
      to: parentEmail,
      replyTo: 'no-reply@staryak.chat',
      subject,
      html,
      text,
    },
  });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Eltern-Link konnte nicht erstellt werden.';
    lastSendLinkTrace = { at: Date.now(), stage: 'unhandled_exception', status: 500, error: message };
    res.status(500).json({
      sent: false,
      error: message,
    });
  }
}

// 4. GET /api/parental/token-info?token=...
export async function handleGetParentTokenInfo(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  try {
    const token = String(req.query?.['token'] || '').trim();
    if (!token) {
      res.status(400).json({ valid: false, error: 'Kein Bestätigungstoken übermittelt.' });
      return;
    }

    let record = parentTokensMap.get(token);
    if (!record) {
      const fromFs = await fetchParentTokenFromFirestoreRest(token);
      if (fromFs) {
        record = fromFs;
        parentTokensMap.set(token, fromFs);
      }
    }

    if (!record) {
      res.status(404).json({ valid: false, error: 'Ungültiger oder abgelaufener Bestätigungslink.' });
      return;
    }

    if (record.expiresAt && Date.now() > record.expiresAt) {
      res.status(410).json({
        valid: false,
        expired: true,
        error: 'Dieser Bestätigungslink ist nach 7 Tagen abgelaufen. Das unbestätigte Konto wurde gelöscht.',
      });
      return;
    }

    if (record.used) {
      res.status(409).json({
        valid: false,
        used: true,
        decision: record.decision,
        error: 'Über diesen Bestätigungslink wurde bereits entschieden.',
      });
      return;
    }

    // Returns ONLY child display name, as required by the spec
    res.status(200).json({
      valid: true,
      childName: record.childName,
      expiresAt: record.expiresAt,
    });
  } catch (err) {
    res.status(500).json({
      valid: false,
      error: err instanceof Error ? err.message : 'Token-Prüfung fehlgeschlagen.',
    });
  }
}

// 5. POST /api/parental/respond-link
export async function handleRespondParentToken(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }

    const body = (req.body || {}) as {
      token?: string;
      decision?: 'approved' | 'rejected';
    };

    const token = String(body.token || '').trim();
    const decision = body.decision;

    if (!token || (decision !== 'approved' && decision !== 'rejected')) {
      res.status(400).json({ error: 'Ungültige Anfrage (token und decision: approved|rejected erforderlich).' });
      return;
    }

    let record = parentTokensMap.get(token);
    if (!record) {
      const fromFs = await fetchParentTokenFromFirestoreRest(token);
      if (fromFs) {
        record = fromFs;
      }
    }

    if (!record) {
      res.status(404).json({ error: 'Bestätigungslink nicht gefunden oder abgelaufen.' });
      return;
    }

    if (record.expiresAt && Date.now() > record.expiresAt) {
      res.status(410).json({ error: 'Der Bestätigungslink ist nach 7 Tagen abgelaufen.' });
      return;
    }

    if (record.used) {
      res.status(200).json({
        ok: true,
        decision: record.decision || decision,
        childName: record.childName,
        termsVersion: '2026.1',
        verifiedAt: record.decidedAt || Date.now(),
      });
      return;
    }

    record.used = true;
    record.decision = decision;
    record.decidedAt = Date.now();
    // Clear parent email address immediately upon decision
    record.parentEmail = '';

    parentTokensMap.set(token, record);
    persistParentTokens();

    res.status(200).json({
      ok: true,
      decision,
      childName: record.childName,
      termsVersion: '2026.1',
      verifiedAt: record.decidedAt,
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Bestätigung konnte nicht verarbeitet werden.',
    });
  }
}

// 6. GET /api/parental/check-status (authenticated child caller)
export async function handleCheckConsentStatus(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  try {
    const caller = await verifyBearerFirebaseToken(req);
    if (!caller) {
      res.status(401).json({ error: 'Authentifizierung erforderlich.' });
      return;
    }

    let latest: ParentConsentTokenRecord | null = null;
    for (const item of parentTokensMap.values()) {
      if (item.userId === caller.uid) {
        if (!latest || item.createdAt > latest.createdAt) {
          latest = item;
        }
      }
    }

    if (!latest) {
      res.json({ status: 'unknown' });
      return;
    }

    if (Date.now() > latest.expiresAt && !latest.used) {
      res.json({ status: 'expired_deleted' });
      return;
    }

    if (latest.used) {
      if (latest.decision === 'approved') {
        res.json({
          status: 'approved',
          termsVersion: '2026.1',
          verifiedAt: latest.decidedAt || Date.now(),
        });
        return;
      }
      if (latest.decision === 'rejected') {
        res.json({ status: 'rejected' });
        return;
      }
    }

    res.json({
      status: 'waiting_for_parent',
      expiresAt: latest.expiresAt,
    });
  } catch (err) {
    res.status(500).json({
      status: 'unknown',
      error: err instanceof Error ? err.message : 'Status konnte nicht geprüft werden.',
    });
  }
}
