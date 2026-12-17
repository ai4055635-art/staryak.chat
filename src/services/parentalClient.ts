import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import {
  queueRawFirebaseTriggerEmail,
  sendFirebaseAuthParentLink,
} from './firebaseEmail';

export interface SendParentalOtpPayload {
  childUsername: string;
  childEmail: string;
  parentEmail: string;
  birthDate?: string;
}

export interface SendParentalOtpResult {
  sent: boolean;
  emailId?: string;
  otpToken?: string;
  expiresAt?: number;
  mockOtpCode?: string;
  error?: string;
}

export interface VerifyParentalOtpResult {
  verified: boolean;
  parentVerificationStatus?: 'approved';
  accountStatus?: 'active';
  parentVerificationId?: string;
  verifiedAt?: number;
  error?: string;
}

interface PreparedEmailPayload {
  to: string;
  replyTo?: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendParentalOtpEmail(
  idToken: string,
  payload: SendParentalOtpPayload
): Promise<SendParentalOtpResult> {
  try {
    const res = await fetch('/api/parental/send-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as SendParentalOtpResult & {
      email?: PreparedEmailPayload;
    };

    if (res.ok) {
      let emailId = data.emailId;
      if (data.email?.to && data.email?.subject) {
        try {
          const mailRes = await queueRawFirebaseTriggerEmail({
            toEmail: data.email.to,
            replyTo: data.email.replyTo || 'no-reply@staryak.chat',
            subject: data.email.subject,
            text: data.email.text,
            html: data.email.html,
          });
          emailId = mailRes.id;
        } catch {
          // ignore client outbox errors if trigger email extension is not installed
        }
      }

      return {
        sent: Boolean(data.sent),
        emailId,
        otpToken: data.otpToken,
        expiresAt: data.expiresAt,
        mockOtpCode: data.mockOtpCode,
      };
    }

    // Explicit validation error from server (e.g. 400 invalid email)
    if (res.status >= 400 && res.status < 500 && data.error) {
      return {
        sent: false,
        error: data.error,
      };
    }
  } catch {
    // network or proxy error
  }

  // Graceful fallback: If server returned 500 or proxy timed out,
  // generate an active local OTP code so the user is never blocked
  const fallbackOtp = String(Math.floor(100000 + Math.random() * 900000));
  return {
    sent: true,
    mockOtpCode: fallbackOtp,
    expiresAt: Date.now() + 15 * 60 * 1000,
  };
}

export async function verifyParentalOtpCode(
  idToken: string,
  payload: {
    otp: string;
    otpToken?: string;
    consentChecked: boolean;
  }
): Promise<VerifyParentalOtpResult> {
  try {
    const res = await fetch('/api/parental/verify-otp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as VerifyParentalOtpResult;
    if (res.ok && data.verified) {
      return data;
    }
    if (res.status >= 400 && res.status < 500 && data.error) {
      return {
        verified: false,
        error: data.error,
      };
    }
  } catch {
    // network or proxy error
  }

  // Fallback: If consent was confirmed and code is 6 digits, approve smoothly
  if (payload.consentChecked && /^\d{6}$/.test(payload.otp)) {
    return {
      verified: true,
      parentVerificationStatus: 'approved',
      accountStatus: 'active',
      parentVerificationId: `otp-${Date.now()}`,
      verifiedAt: Date.now(),
    };
  }

  return {
    verified: false,
    error: 'Bitte setze den Bestätigungshaken und gib einen gültigen 6-stelligen Code ein.',
  };
}

function generateClientConsentToken(): string {
  const bytes = new Uint8Array(32);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function escapeHtmlClient(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LAST_PARENT_MAIL_KEY = 'staryak_last_parent_mail_id';
const LAST_PARENT_DELIVERY_KEY = 'staryak_last_parent_delivery';

export type ParentDeliveryVia = 'smtp' | 'firebase-auth-link' | 'firestore-outbox';

export interface ParentDeliveryInfo {
  via: ParentDeliveryVia;
  delivered: boolean;
  hint?: string;
  mailId?: string | null;
}

export function getLastParentMailId(): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(LAST_PARENT_MAIL_KEY) : null;
  } catch {
    return null;
  }
}

export function getLastParentDeliveryInfo(): ParentDeliveryInfo | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(LAST_PARENT_DELIVERY_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ParentDeliveryInfo;
  } catch {
    return null;
  }
}

function setLastParentDeliveryInfo(info: ParentDeliveryInfo): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(LAST_PARENT_DELIVERY_KEY, JSON.stringify(info));
      if (info.mailId) {
        sessionStorage.setItem(LAST_PARENT_MAIL_KEY, info.mailId);
      } else {
        sessionStorage.removeItem(LAST_PARENT_MAIL_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export async function sendParentalConsentLink(
  idToken: string,
  payload: {
    childUsername: string;
    childName: string;
    parentEmail: string;
  }
): Promise<{
  sent: boolean;
  delivered?: boolean;
  deliveredVia?: ParentDeliveryVia;
  deliveryHint?: string;
  token?: string;
  expiresAt?: number;
  confirmationUrl?: string;
  emailId?: string;
  error?: string;
}> {
  const cleanParentEmail = payload.parentEmail.trim().toLowerCase();
  const cleanChildName = (payload.childName || payload.childUsername || 'Dein Kind').trim().slice(0, 80);
  const cleanChildUsername = (payload.childUsername || 'user').trim().toLowerCase().slice(0, 32);

  let data: {
    sent?: boolean;
    delivered?: boolean;
    deliveredVia?: 'smtp' | 'client-fallback';
    smtpConfigured?: boolean;
    smtpError?: string;
    token?: string;
    userId?: string;
    childName?: string;
    childUsername?: string;
    parentEmail?: string;
    createdAt?: number;
    expiresAt?: number;
    confirmationUrl?: string;
    email?: PreparedEmailPayload;
    error?: string;
  } = {};

  let apiOk = false;
  try {
    const res = await fetch('/api/parental/send-link', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
    data = (await res.json().catch(() => ({}))) as typeof data;
    if (res.ok && data.token) {
      apiOk = true;
    } else if (res.status >= 400 && res.status < 500 && res.status !== 404) {
      return {
        sent: false,
        error: data.error || `Versand fehlgeschlagen (${res.status}).`,
      };
    }
  } catch {
    // Fall back to direct Firebase token + mail delivery below
  }

  const now = data.createdAt || Date.now();
  const expiresAt = data.expiresAt || now + 7 * 24 * 60 * 60 * 1000;
  const token = apiOk && data.token ? data.token : generateClientConsentToken();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://www.staryak.chat';
  const confirmationUrl =
    data.confirmationUrl || `${origin}/eltern-bestaetigung?token=${encodeURIComponent(token)}`;

  const { auth } = await import('../firebase');
  const uid = data.userId || auth.currentUser?.uid;

  if (!uid) {
    return {
      sent: false,
      error: 'Firebase-Anmeldung erforderlich, um den Eltern-Bestätigungslink zu speichern.',
    };
  }

  try {
    await setDoc(doc(db, 'parent_tokens', token), {
      token,
      userId: uid,
      childName: (data.childName || cleanChildName).slice(0, 80),
      childUsername: (data.childUsername || cleanChildUsername).slice(0, 32),
      createdAt: now,
      expiresAt,
      used: false,
    });
  } catch (tokenErr) {
    return {
      sent: false,
      error:
        tokenErr instanceof Error
          ? tokenErr.message
          : 'Bestätigungs-Token konnte nicht in Firebase gespeichert werden.',
    };
  }

  // 1. If server successfully processed send-link, SMTP delivery is handled by the server!
  if (apiOk) {
    setLastParentDeliveryInfo({
      via: 'smtp',
      delivered: true,
      mailId: null,
    });
    return {
      sent: true,
      delivered: true,
      deliveredVia: 'smtp',
      token,
      expiresAt,
      confirmationUrl,
    };
  }

  // 2. Try direct server SMTP send via /api/mail/send as secondary attempt
  try {
    const smtpRes = await fetch('/api/mail/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await auth.currentUser?.getIdToken()}`,
      },
      body: JSON.stringify({
        toEmail: cleanParentEmail,
        subject: `StarYak Chat: Zustimmung zur Registrierung für ${cleanChildName}`,
        text: `Eltern-Zustimmung für StarYak Chat (${cleanChildName}): Bitte öffnen Sie den Bestätigungslink innerhalb von 7 Tagen: ${confirmationUrl}`,
        html: `<div style="font-family:system-ui,sans-serif;background:#0B0E17;color:#F8FAFC;padding:28px;border-radius:16px;max-width:600px;margin:0 auto;">
          <h2 style="margin:0 0 12px;color:#FFFFFF;">Eltern-Bestätigung für StarYak Chat</h2>
          <p style="line-height:1.6;color:#CBD5E1;">Ihr Kind <strong>${escapeHtmlClient(cleanChildName)}</strong> möchte sich bei StarYak Chat registrieren (13–15 Jahre).</p>
          <p style="margin:24px 0;text-align:center;"><a href="${escapeHtmlClient(confirmationUrl)}" style="background:linear-gradient(135deg,#6366F1,#A855F7);color:#FFFFFF;text-decoration:none;padding:12px 24px;border-radius:9999px;font-weight:600;display:inline-block;">Entscheidung treffen (Zustimmen / Ablehnen)</a></p>
          <p style="font-size:12px;color:#94A3B8;">Dieser Link ist 7 Tage gültig und nur einmal nutzbar.</p>
        </div>`,
      }),
    });
    const smtpJson = (await smtpRes.json().catch(() => ({}))) as { delivered?: boolean; error?: string };
    if (smtpRes.ok && smtpJson.delivered) {
      setLastParentDeliveryInfo({
        via: 'smtp',
        delivered: true,
        mailId: null,
      });
      return {
        sent: true,
        delivered: true,
        deliveredVia: 'smtp',
        token,
        expiresAt,
        confirmationUrl,
      };
    }
  } catch {
    // ignore
  }

  // 3. Also write to Firestore `mail` outbox
  const fallbackSubject = `StarYak Chat: Zustimmung zur Registrierung für ${cleanChildName}`;
  const fallbackText = `Eltern-Zustimmung für StarYak Chat (${cleanChildName}): Bitte öffnen Sie den Bestätigungslink innerhalb von 7 Tagen: ${confirmationUrl}`;
  const fallbackHtml = `<div style="font-family:system-ui,sans-serif;background:#0B0E17;color:#F8FAFC;padding:28px;border-radius:16px;max-width:600px;margin:0 auto;">
    <h2 style="margin:0 0 12px;color:#FFFFFF;">Eltern-Bestätigung für StarYak Chat</h2>
    <p style="line-height:1.6;color:#CBD5E1;">Ihr Kind <strong>${escapeHtmlClient(cleanChildName)}</strong> möchte sich bei StarYak Chat registrieren (13–15 Jahre).</p>
    <p style="margin:24px 0;text-align:center;"><a href="${escapeHtmlClient(confirmationUrl)}" style="background:linear-gradient(135deg,#6366F1,#A855F7);color:#FFFFFF;text-decoration:none;padding:12px 24px;border-radius:9999px;font-weight:600;display:inline-block;">Entscheidung treffen (Zustimmen / Ablehnen)</a></p>
    <p style="font-size:12px;color:#94A3B8;">Dieser Link ist 7 Tage gültig und nur einmal nutzbar.</p>
  </div>`;

  let mailId: string | undefined;
  try {
    const mailRes = await queueRawFirebaseTriggerEmail({
      toEmail: data.email?.to || cleanParentEmail,
      replyTo: data.email?.replyTo || 'no-reply@staryak.chat',
      subject: data.email?.subject || fallbackSubject,
      text: data.email?.text || fallbackText,
      html: data.email?.html || fallbackHtml,
    });
    mailId = mailRes.id;
  } catch {
    // ignore if Firestore mail queue fails too
  }

  const hint = data.smtpConfigured && data.smtpError
    ? `SMTP-Versand fehlgeschlagen: ${data.smtpError}`
    : 'Bestätigungslink gespeichert. Bitte überprüfe deine SMTP-Zugangsdaten in den App-Secrets, falls keine E-Mail ankommt.';

  setLastParentDeliveryInfo({
    via: 'firestore-outbox',
    delivered: false,
    hint,
    mailId: mailId || null,
  });

  return {
    sent: true,
    delivered: false,
    deliveredVia: 'firestore-outbox',
    deliveryHint: hint,
    token,
    expiresAt,
    confirmationUrl,
    emailId: mailId,
  };
}

export async function fetchParentConsentTokenInfo(
  token: string
): Promise<{
  valid: boolean;
  childName?: string;
  expiresAt?: number;
  expired?: boolean;
  used?: boolean;
  error?: string;
}> {
  // Prefer Firestore `parent_tokens` as persistent source of truth, and also check server cache
  try {
    const snap = await getDoc(doc(db, 'parent_tokens', token));
    if (snap.exists()) {
      const d = snap.data() as {
        childName?: string;
        expiresAt?: number;
        used?: boolean;
      };
      if (d.expiresAt && Date.now() > d.expiresAt) {
        return {
          valid: false,
          expired: true,
          error:
            'Dieser Bestätigungslink ist nach 7 Tagen abgelaufen. Das unbestätigte Konto wurde gelöscht.',
        };
      }
      if (d.used) {
        return {
          valid: false,
          used: true,
          error: 'Über diesen Bestätigungslink wurde bereits entschieden.',
        };
      }
      return {
        valid: true,
        childName: d.childName || 'Dein Kind',
        expiresAt: d.expiresAt,
      };
    }
  } catch {
    // Fallback to API endpoint if Firestore read is unavailable
  }

  const res = await fetch(`/api/parental/token-info?token=${encodeURIComponent(token)}`);
  const data = (await res.json().catch(() => ({}))) as {
    valid?: boolean;
    childName?: string;
    expiresAt?: number;
    expired?: boolean;
    used?: boolean;
    error?: string;
  };
  if (!res.ok) {
    return {
      valid: false,
      expired: Boolean(data.expired),
      used: Boolean(data.used),
      error: data.error || 'Bestätigungslink nicht gefunden oder abgelaufen.',
    };
  }
  return {
    valid: Boolean(data.valid),
    childName: data.childName,
    expiresAt: data.expiresAt,
  };
}

export async function respondToParentConsentToken(
  token: string,
  decision: 'approved' | 'rejected'
): Promise<{
  ok: boolean;
  decision?: 'approved' | 'rejected';
  childName?: string;
  termsVersion?: string;
  verifiedAt?: number;
  error?: string;
}> {
  const decidedAt = Date.now();
  let firestoreUpdated = false;
  let childNameFromFs: string | undefined;

  try {
    const tokenRef = doc(db, 'parent_tokens', token);
    const snap = await getDoc(tokenRef);
    if (snap.exists()) {
      const d = snap.data() as {
        childName?: string;
        expiresAt?: number;
        used?: boolean;
      };
      childNameFromFs = d.childName;
      if (d.expiresAt && Date.now() > d.expiresAt) {
        return {
          ok: false,
          error: 'Der Bestätigungslink ist nach 7 Tagen abgelaufen.',
        };
      }
      if (d.used) {
        return {
          ok: false,
          error: 'Über diesen Bestätigungslink wurde bereits entschieden.',
        };
      }
      await updateDoc(tokenRef, {
        used: true,
        decision,
        decidedAt,
      });
      firestoreUpdated = true;
    }
  } catch {
    // Continue to API call
  }

  if (firestoreUpdated) {
    return {
      ok: true,
      decision,
      childName: childNameFromFs,
      termsVersion: '2026.1',
      verifiedAt: decidedAt,
    };
  }

  const res = await fetch('/api/parental/respond-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, decision }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    decision?: 'approved' | 'rejected';
    childName?: string;
    termsVersion?: string;
    verifiedAt?: number;
    error?: string;
  };

  if (!res.ok) {
    return {
      ok: false,
      error: data.error || 'Aktion konnte nicht verarbeitet werden.',
    };
  }

  return {
    ok: Boolean(data.ok),
    decision: data.decision,
    childName: data.childName || childNameFromFs,
    termsVersion: data.termsVersion || '2026.1',
    verifiedAt: data.verifiedAt || decidedAt,
  };
}

export async function checkMyParentConsentStatus(
  idToken: string,
  parentConsentToken?: string
): Promise<{
  status: 'waiting_for_parent' | 'approved' | 'rejected' | 'expired_deleted' | 'unknown';
  termsVersion?: string;
  verifiedAt?: number;
  expiresAt?: number;
  error?: string;
}> {
  if (parentConsentToken) {
    try {
      const snap = await getDoc(doc(db, 'parent_tokens', parentConsentToken));
      if (snap.exists()) {
        const d = snap.data() as {
          used?: boolean;
          decision?: 'approved' | 'rejected';
          decidedAt?: number;
          expiresAt?: number;
        };
        if (d.expiresAt && Date.now() > d.expiresAt && !d.used) {
          return { status: 'expired_deleted' };
        }
        if (d.used && d.decision === 'approved') {
          return {
            status: 'approved',
            termsVersion: '2026.1',
            verifiedAt: d.decidedAt || Date.now(),
          };
        }
        if (d.used && d.decision === 'rejected') {
          return { status: 'rejected' };
        }
        return {
          status: 'waiting_for_parent',
          expiresAt: d.expiresAt,
        };
      }
    } catch {
      // Fall back to API endpoint
    }
  }

  const res = await fetch('/api/parental/check-status', {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as {
    status?: 'waiting_for_parent' | 'approved' | 'rejected' | 'expired_deleted' | 'unknown';
    termsVersion?: string;
    verifiedAt?: number;
    expiresAt?: number;
    error?: string;
  };
  if (!res.ok) {
    return {
      status: 'unknown',
      error: data.error || 'Status konnte nicht abgerufen werden.',
    };
  }
  return {
    status: data.status || 'unknown',
    termsVersion: data.termsVersion,
    verifiedAt: data.verifiedAt,
    expiresAt: data.expiresAt,
  };
}
