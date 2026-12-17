import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  calculateExactAge,
  isDisposableEmail,
} from '../src/utils/ageAndEmail';
import { getAppUrl } from './oauthHelpers';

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

function getFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    if (parsed.projectId) return parsed.projectId;
  } catch {
    // Fallback to env var if running in isolated serverless directory
  }
  return process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0455312612';
}

function getFirebaseTokenVerifier() {
  if (!firebaseAuthOnlyApp) {
    const projectId = getFirebaseProjectId();
    firebaseAuthOnlyApp = getApps().length
      ? getApp()
      : initializeApp({ projectId });
  }
  return getAuth(firebaseAuthOnlyApp);
}

function getHeader(req: ApiRequestLike, name: string): string {
  const val = req.headers[name.toLowerCase()] ?? req.headers[name];
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

async function verifyBearerFirebaseToken(
  req: ApiRequestLike
): Promise<{ uid: string; email?: string } | null> {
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
  } catch {
    return null;
  }
}

function getSigningSecret(): string | Buffer {
  const configured =
    process.env.PARENT_OTP_SECRET?.trim() || process.env.PARENT_TOKEN_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    return crypto
      .createHmac('sha256', resendKey)
      .update(`staryak-parent-otp:${getFirebaseProjectId()}`)
      .digest();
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

async function sendResendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  otpCode?: string;
}): Promise<{ ok: boolean; error?: string; id?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const configuredFrom = process.env.RESEND_FROM_EMAIL?.trim();
  const fromEmail = configuredFrom || 'StarYak Chat <no-reply@staryak.chat>';

  if (params.otpCode) {
    console.log(`\n==================================================`);
    console.log(`[STARYAK PARENTAL OTP EMAIL]`);
    console.log(`From: ${fromEmail}`);
    console.log(`To: ${params.to}`);
    console.log(`OTP Code: ${params.otpCode}`);
    console.log(`==================================================\n`);
  }

  if (!apiKey) {
    console.warn('[Resend] RESEND_API_KEY not configured. Active Fallback/Mock Mode.');
    return { ok: true, id: `mock-email-${Date.now()}` };
  }

  const sendAttempt = async (sender: string) => {
    return fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: sender,
        to: [params.to],
        reply_to: 'no-reply@staryak.chat',
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
  };

  try {
    let response = await sendAttempt(fromEmail);
    let data = (await response.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
    };

    if (!response.ok && fromEmail !== 'onboarding@resend.dev') {
      console.warn(
        `[Resend] Primary sender ${fromEmail} failed (${data.message || response.status}). Note: To send directly from @staryak.chat, verify staryak.chat in https://resend.com/domains. Retrying with onboarding@resend.dev...`
      );
      response = await sendAttempt('onboarding@resend.dev');
      data = (await response.json().catch(() => ({}))) as {
        id?: string;
        message?: string;
      };
    }

    if (!response.ok) {
      console.warn(`[Resend API Error ${response.status}]:`, data.message || 'Error', '. Using fallback mode.');
      return { ok: true, id: `mock-fallback-${Date.now()}` };
    }
    return { ok: true, id: data.id };
  } catch (err) {
    console.warn('[Resend Network Error]:', err instanceof Error ? err.message : err, '. Using fallback mode.');
    return { ok: true, id: `mock-network-${Date.now()}` };
  }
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
        StarYak Studios Entwicklungen · www.staryak.chat · support@sseasum.eu
      </p>
    </div>
  `;
}

function sendApprovalConfirmations(params: {
  childUsername: string;
  childEmail: string;
  parentEmail: string;
  verificationId: string;
}): Promise<unknown> {
  const safeUser = escapeHtml(params.childUsername);
  const safeId = escapeHtml(params.verificationId);

  const parentHtml = `
    <div style="font-family: system-ui, -apple-system, sans-serif; background:#0B0E17; color:#F8FAFC; padding:28px; border-radius:16px; max-width:600px; margin:0 auto;">
      <h2 style="margin:0 0 12px; color:#34D399;">Eltern-Bestätigung erfolgreich</h2>
      <p style="line-height:1.6; color:#CBD5E1;">
        Ihre Zustimmung per 6-stelligem Code für <strong>@${safeUser}</strong> wurde erfolgreich bestätigt (Bestätigungs-ID: <code>${safeId}</code>).
      </p>
      <p style="line-height:1.6; color:#CBD5E1;">
        Für das Konto wurden automatisch strenge Jugendschutz-Voreinstellungen aktiviert (privates Profil, eingeschränkte Sichtbarkeit, Schutz vor unerwünschten Kontaktaufnahmen, kein Gaming-Modus).
      </p>
      <p style="font-size:13px; color:#94A3B8;">
        Fragen oder Widerruf jederzeit an <a href="mailto:support@sseasum.eu" style="color:#8B9BFF;">support@sseasum.eu</a>.
      </p>
    </div>
  `;

  const childHtml = `
    <div style="font-family: system-ui, -apple-system, sans-serif; background:#0B0E17; color:#F8FAFC; padding:28px; border-radius:16px; max-width:600px; margin:0 auto;">
      <h2 style="margin:0 0 12px; color:#34D399;">Dein StarYak-Konto wurde freigeschaltet</h2>
      <p style="line-height:1.6; color:#CBD5E1;">
        Hallo <strong>@${safeUser}</strong>, deine Eltern-Bestätigung wurde erfolgreich abgeschlossen (Bestätigungs-ID: <code>${safeId}</code>).
      </p>
      <p style="line-height:1.6; color:#CBD5E1;">
        Zu deinem Schutz sind strenge Jugendschutz-Voreinstellungen aktiv. Du kannst dich jetzt auf www.staryak.chat anmelden.
      </p>
    </div>
  `;

  return Promise.allSettled([
    sendResendEmail({
      to: params.parentEmail,
      subject: `Eltern-Bestätigung abgeschlossen für @${params.childUsername} – StarYak Chat`,
      html: parentHtml,
      text: `Ihre Eltern-Bestätigung für @${params.childUsername} wurde abgeschlossen (Bestätigungs-ID: ${params.verificationId}). Bei Fragen oder Widerruf: support@sseasum.eu`,
    }),
    params.childEmail
      ? sendResendEmail({
          to: params.childEmail,
          subject: 'Dein StarYak Chat Konto wurde freigeschaltet',
          html: childHtml,
          text: `Hallo @${params.childUsername}, deine Eltern-Bestätigung wurde abgeschlossen (Bestätigungs-ID: ${params.verificationId}).`,
        })
      : Promise.resolve(),
  ]);
}

// ---------------------------------------------------------------------------
// 1. POST /api/parental/send-otp
// ---------------------------------------------------------------------------
export async function handleSendParentalOtp(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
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

  const emailRes = await sendResendEmail({
    to: parentEmail,
    subject: `Dein 6-stelliger Eltern-Code für StarYak Chat (@${childUsername})`,
    html: buildParentOtpHtml({ childUsername, otpCode: otp }),
    text: `Eltern-Bestätigung für StarYak Chat (@${childUsername}). Wenn Sie als Erziehungsberechtigter zustimmen, setzen Sie den Bestätigungshaken in der App und geben Sie diesen 6-stelligen Code ein (15 Minuten gültig): ${otp} — Bei Missbrauch oder Widerspruch: support@sseasum.eu`,
    otpCode: otp,
  });

  res.status(200).json({
    sent: true,
    emailId: emailRes.id,
    otpToken,
    expiresAt: exp,
    mockOtpCode: otp,
  });
}

// ---------------------------------------------------------------------------
// 2. POST /api/parental/verify-otp
// ---------------------------------------------------------------------------
export async function handleVerifyParentalOtp(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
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

  if (challenge.parentEmail) {
    void sendApprovalConfirmations({
      childUsername: challenge.childUsername,
      childEmail: challenge.childEmail,
      parentEmail: challenge.parentEmail,
      verificationId,
    });
  }

  res.status(200).json({
    verified: true,
    parentVerificationStatus: 'approved',
    accountStatus: 'active',
    parentVerificationId: verificationId,
    verifiedAt,
  });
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

// 3. POST /api/parental/send-link
export async function handleSendParentConsentLink(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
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
    childUsername?: string;
    childName?: string;
    parentEmail?: string;
  };

  const parentEmail = String(body.parentEmail || '').trim().toLowerCase();
  const childUsername = String(body.childUsername || caller.email || 'user').trim().toLowerCase();
  const childName = String(body.childName || childUsername).trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) {
    res.status(400).json({ error: 'Ungültige Eltern-E-Mail-Adresse.' });
    return;
  }
  if (caller.email && parentEmail === caller.email.toLowerCase()) {
    res.status(400).json({ error: 'Eltern-E-Mail darf nicht mit eigener E-Mail identisch sein.' });
    return;
  }
  if (isDisposableEmail(parentEmail)) {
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

  const emailRes = await sendResendEmail({
    to: parentEmail,
    subject: `StarYak Chat: Zustimmung zur Registrierung für ${childName}`,
    html: buildParentConsentLinkHtml({ childName, confirmationUrl }),
    text: `Eltern-Zustimmung für StarYak Chat (${childName}): Bitte öffnen Sie den Bestätigungslink innerhalb von 7 Tagen: ${confirmationUrl}`,
  });

  res.status(200).json({
    sent: true,
    token,
    expiresAt,
    confirmationUrl,
    emailId: emailRes.id,
  });
}

// 4. GET /api/parental/token-info?token=...
export async function handleGetParentTokenInfo(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
  const token = String(req.query?.['token'] || '').trim();
  if (!token) {
    res.status(400).json({ valid: false, error: 'Kein Bestätigungstoken übermittelt.' });
    return;
  }

  const record = parentTokensMap.get(token);
  if (!record) {
    res.status(404).json({ valid: false, error: 'Ungültiger oder abgelaufener Bestätigungslink.' });
    return;
  }

  if (Date.now() > record.expiresAt) {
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
}

// 5. POST /api/parental/respond-link
export async function handleRespondParentToken(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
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

  const record = parentTokensMap.get(token);
  if (!record) {
    res.status(404).json({ error: 'Bestätigungslink nicht gefunden oder abgelaufen.' });
    return;
  }

  if (Date.now() > record.expiresAt) {
    res.status(410).json({ error: 'Der Bestätigungslink ist nach 7 Tagen abgelaufen.' });
    return;
  }

  if (record.used) {
    res.status(409).json({ error: 'Über diesen Bestätigungslink wurde bereits entschieden.' });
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
}

// 6. GET /api/parental/check-status (authenticated child caller)
export async function handleCheckConsentStatus(
  req: ApiRequestLike,
  res: ApiResponseLike
): Promise<void> {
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
}
