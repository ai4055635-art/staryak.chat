import {
  sendEmailVerification,
  sendPasswordResetEmail,
  sendSignInLinkToEmail,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  isValidUsernameFormat,
  normalizeUsername,
  resolveEmailForUsername,
} from './firestoreSync';

export interface MailDeliveryStatus {
  exists: boolean;
  state: 'SUCCESS' | 'ERROR' | 'PROCESSING' | 'PENDING' | 'RETRY' | 'NOT_PROCESSED';
  error?: string;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildStarYakHtmlEmail(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="de">
  <body style="margin:0;padding:24px;background-color:#0B0E17;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#E2E8F0;">
    <table width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;background-color:#131726;border:1px solid rgba(255,255,255,0.12);border-radius:20px;overflow:hidden;">
      <tr>
        <td style="padding:24px 28px;border-bottom:1px solid rgba(255,255,255,0.08);">
          <div style="font-size:20px;font-weight:800;color:#FFFFFF;">Star<span style="color:#8B9BFF;">Yak</span> Chat</div>
          <div style="font-size:13px;color:#FBBF24;margin-top:4px;">${escapeHtml(title)}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 28px;font-size:15px;line-height:1.6;color:#E2E8F0;">${bodyHtml}</td>
      </tr>
    </table>
  </body>
</html>`.slice(0, 15900);
}

export async function sendFirebaseVerificationEmail(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Bitte melde dich zuerst mit deinem StarYak-Konto an.');
  }
  auth.languageCode = 'de';
  await sendEmailVerification(user);
}

export async function sendFirebaseAuthParentLink(params: {
  toEmail: string;
  confirmationUrl: string;
}): Promise<{ sent: boolean; code?: string; error?: string }> {
  const toEmail = params.toEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    return { sent: false, error: 'Ungültige Eltern-E-Mail-Adresse.' };
  }
  try {
    auth.languageCode = 'de';
    await sendSignInLinkToEmail(auth, toEmail, {
      url: params.confirmationUrl,
      handleCodeInApp: true,
    });
    return { sent: true };
  } catch (err) {
    const code = String((err as { code?: string })?.code || '');
    return {
      sent: false,
      code,
      error: err instanceof Error ? err.message : 'Firebase Auth Link konnte nicht gesendet werden.',
    };
  }
}

export async function reloadAndCheckEmailVerified(): Promise<{
  emailVerified: boolean;
  email: string | null;
}> {
  const user = auth.currentUser;
  if (!user) {
    return { emailVerified: false, email: null };
  }
  await user.reload();
  return {
    emailVerified: Boolean(auth.currentUser?.emailVerified),
    email: auth.currentUser?.email || null,
  };
}

export async function sendFirebasePasswordReset(identifier: string): Promise<string> {
  const trimmed = identifier.trim();
  if (!trimmed) {
    throw new Error('Bitte gib deine E-Mail-Adresse oder deinen @benutzernamen ein.');
  }

  let targetEmail = trimmed.toLowerCase();
  const looksLikeEmail =
    !trimmed.startsWith('@') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);

  if (!looksLikeEmail) {
    const cleanHandle = normalizeUsername(trimmed);
    if (!isValidUsernameFormat(cleanHandle)) {
      throw new Error('Bitte gib eine gültige E-Mail-Adresse oder einen @benutzernamen ein.');
    }
    const resolved = await resolveEmailForUsername(cleanHandle);
    if (!resolved) {
      throw new Error(`Kein Konto mit @${cleanHandle} gefunden.`);
    }
    targetEmail = resolved;
  }

  auth.languageCode = 'de';
  await sendPasswordResetEmail(auth, targetEmail);
  return targetEmail;
}

export function buildMailtoHref(toEmail: string, subject: string, bodyText: string): string {
  const cleanTo = encodeURIComponent(toEmail.trim());
  const cleanSubject = encodeURIComponent(subject.trim());
  const cleanBody = encodeURIComponent(bodyText.trim());
  return `mailto:${cleanTo}?subject=${cleanSubject}&body=${cleanBody}`;
}

export async function queueRawFirebaseTriggerEmail(params: {
  toEmail: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}): Promise<{ id: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Bitte melde dich zuerst bei Firebase an.');
  }

  const toEmail = params.toEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    throw new Error('Bitte gib eine gültige Empfänger-E-Mail-Adresse ein.');
  }

  const mailId = `mail-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const docPath = `mail/${mailId}`;

  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    to: [toEmail.slice(0, 120)],
    message: {
      subject: params.subject.slice(0, 200),
      text: params.text.slice(0, 8000),
      html: params.html.slice(0, 16000),
    },
    createdAt: serverTimestamp(),
  };

  if (params.replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(params.replyTo.trim())) {
    payload.replyTo = params.replyTo.trim().toLowerCase().slice(0, 120);
  }

  try {
    const idToken = await user.getIdToken();
    const smtpRes = await fetch('/api/mail/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        toEmail,
        subject: params.subject.slice(0, 200),
        text: params.text.slice(0, 8000),
        html: params.html.slice(0, 16000),
        replyTo: params.replyTo,
      }),
    });
    const smtpJson = (await smtpRes.json().catch(() => ({}))) as {
      delivered?: boolean;
    };
    if (smtpRes.ok && smtpJson.delivered) {
      await setDoc(doc(db, 'mail', mailId), payload).catch(() => {});
      return { id: mailId };
    }
  } catch {
    // Fall back to Firestore outbox below
  }

  try {
    await setDoc(doc(db, 'mail', mailId), payload);
    return { id: mailId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function getMailDeliveryStatus(mailId: string): Promise<MailDeliveryStatus> {
  if (!mailId || !auth.currentUser) {
    return { exists: false, state: 'NOT_PROCESSED' };
  }
  try {
    const snap = await getDoc(doc(db, 'mail', mailId));
    if (!snap.exists()) {
      return { exists: false, state: 'NOT_PROCESSED' };
    }
    const data = snap.data() as {
      delivery?: {
        state?: string;
        error?: string;
      };
    };
    const rawState = String(data.delivery?.state || '').toUpperCase();
    if (
      rawState === 'SUCCESS' ||
      rawState === 'ERROR' ||
      rawState === 'PROCESSING' ||
      rawState === 'PENDING' ||
      rawState === 'RETRY'
    ) {
      return {
        exists: true,
        state: rawState,
        error: data.delivery?.error ? String(data.delivery.error) : undefined,
      };
    }
    return { exists: true, state: 'NOT_PROCESSED' };
  } catch {
    return { exists: false, state: 'NOT_PROCESSED' };
  }
}

export async function queueFirebaseTriggerEmail(params: {
  toEmail: string;
  subject: string;
  bodyText: string;
  senderName?: string;
  replyTo?: string;
  inviteUrl?: string;
  eventDetails?: { title?: string; dateDisplay?: string; location?: string };
}): Promise<{ id: string; mailtoHref: string }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Bitte melde dich zuerst bei Firebase an.');
  }

  const toEmail = params.toEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail)) {
    throw new Error('Bitte gib eine gültige Empfänger-E-Mail-Adresse ein.');
  }

  const safeSender = (params.senderName || 'StarYak Nutzer').trim();
  const subject = (params.subject || `Nachricht von ${safeSender} über StarYak Chat`).slice(0, 200);
  const text = (params.bodyText || '').slice(0, 8000);

  const eventBlock = params.eventDetails?.title
    ? `<div style="background:#0B0E17;border:1px solid rgba(139,155,255,0.3);border-radius:14px;padding:14px 16px;margin:14px 0;">
         <div style="font-weight:700;color:#FFFFFF;margin-bottom:6px;">📅 ${escapeHtml(params.eventDetails.title)}</div>
         ${
           params.eventDetails.dateDisplay
             ? `<div style="font-size:13px;color:#CBD5E1;">🕒 ${escapeHtml(params.eventDetails.dateDisplay)}</div>`
             : ''
         }
         ${
           params.eventDetails.location
             ? `<div style="font-size:13px;color:#CBD5E1;margin-top:2px;">📍 ${escapeHtml(params.eventDetails.location)}</div>`
             : ''
         }
       </div>`
    : '';

  const inviteButton = params.inviteUrl
    ? `<p style="margin:20px 0;"><a href="${escapeHtml(params.inviteUrl)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#6366F1,#A855F7);color:#FFFFFF;font-weight:600;text-decoration:none;">Chat jetzt öffnen</a></p>`
    : '';

  const html = buildStarYakHtmlEmail(
    `Nachricht von ${safeSender}`,
    `<p style="margin:0 0 12px;white-space:pre-line;">${escapeHtml(text)}</p>${eventBlock}${inviteButton}`
  );

  const res = await queueRawFirebaseTriggerEmail({
    toEmail,
    subject,
    text,
    html,
    replyTo: params.replyTo,
  });

  return {
    id: res.id,
    mailtoHref: buildMailtoHref(toEmail, subject, text),
  };
}
