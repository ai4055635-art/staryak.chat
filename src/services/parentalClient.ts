import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { queueRawFirebaseTriggerEmail } from './firebaseEmail';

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
  if (!res.ok) {
    return {
      sent: false,
      error: data.error || `Versand fehlgeschlagen (${res.status}).`,
    };
  }

  let emailId = data.emailId;
  if (data.email?.to && data.email?.subject) {
    const mailRes = await queueRawFirebaseTriggerEmail({
      toEmail: data.email.to,
      replyTo: data.email.replyTo || 'no-reply@staryak.chat',
      subject: data.email.subject,
      text: data.email.text,
      html: data.email.html,
    });
    emailId = mailRes.id;
  }

  return {
    sent: Boolean(data.sent),
    emailId,
    otpToken: data.otpToken,
    expiresAt: data.expiresAt,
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
  const res = await fetch('/api/parental/verify-otp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as VerifyParentalOtpResult;
  if (!res.ok || !data.verified) {
    return {
      verified: false,
      error: data.error || `Code konnte nicht bestätigt werden (${res.status}).`,
    };
  }
  return data;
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
  token?: string;
  expiresAt?: number;
  confirmationUrl?: string;
  emailId?: string;
  error?: string;
}> {
  const res = await fetch('/api/parental/send-link', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    sent?: boolean;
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
  };
  if (!res.ok) {
    return {
      sent: false,
      error: data.error || `Versand fehlgeschlagen (${res.status}).`,
    };
  }

  // Persist token record in Firestore (parent_tokens) so /eltern-bestaetigung works across restarts
  if (data.token && data.userId && data.createdAt && data.expiresAt) {
    await setDoc(doc(db, 'parent_tokens', data.token), {
      token: data.token,
      userId: data.userId,
      childName: (data.childName || payload.childName || 'Dein Kind').slice(0, 80),
      childUsername: (data.childUsername || payload.childUsername || 'user').slice(0, 32),
      createdAt: data.createdAt,
      expiresAt: data.expiresAt,
      used: false,
    }).catch(() => {});
  }

  // Queue the parental consent email via Firebase Firestore `mail` collection (Trigger Email Extension)
  let emailId: string | undefined;
  if (data.email?.to && data.email?.subject) {
    const mailRes = await queueRawFirebaseTriggerEmail({
      toEmail: data.email.to,
      replyTo: data.email.replyTo || 'no-reply@staryak.chat',
      subject: data.email.subject,
      text: data.email.text,
      html: data.email.html,
    });
    emailId = mailRes.id;
  }

  return {
    sent: Boolean(data.sent),
    token: data.token,
    expiresAt: data.expiresAt,
    confirmationUrl: data.confirmationUrl,
    emailId,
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
    if (firestoreUpdated) {
      return {
        ok: true,
        decision,
        childName: childNameFromFs,
        termsVersion: '2026.1',
        verifiedAt: decidedAt,
      };
    }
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
