#!/usr/bin/env node
/**
 * Setzt die StarYak-Auth-Konfiguration in Supabase:
 * - deutsche E-Mail-Vorlagen (Bestätigung, Passwort-Reset, Magic Link, E-Mail-Änderung,
 *   Einladung, Reauthentifizierung)
 * - Site URL und erlaubte Redirect-URLs
 * - optional Resend-SMTP, wenn RESEND_API_KEY gesetzt ist
 *
 * Benötigt: SUPABASE_ACCESS_TOKEN (Personal Access Token aus dem Supabase-Dashboard).
 * Aufruf: SUPABASE_ACCESS_TOKEN=... [RESEND_API_KEY=...] node scripts/apply-supabase-auth.mjs
 * Optional: EXTRA_REDIRECT_URLS (kommagetrennt) für z. B. Preview-Domains.
 */

const PROJECT_REF = 'gjrkvmgruhsckqmknuko';
const SITE_URL = 'https://www.staryak.chat';
const SENDER_EMAIL = 'noreply@staryak.chat';
const SENDER_NAME = 'StarYak Chat';

const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error('SUPABASE_ACCESS_TOKEN fehlt.');
  process.exit(1);
}

const redirectUrls = [
  'https://www.staryak.chat/**',
  'https://staryak.chat/**',
  'http://localhost:3002/**',
  ...(process.env.EXTRA_REDIRECT_URLS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean),
];

const PREVIEW = 'StarYak Chat';

function layout({ heading, intro, ctaLabel, ctaUrl, after = '', code = '', note = '' }) {
  const button = ctaLabel
    ? `
              <tr>
                <td align="center" style="padding: 8px 0 22px 0;">
                  <a href="${ctaUrl}" target="_blank" rel="noreferrer" style="display: inline-block; background-color: #6a5af9; color: #ffffff; font-size: 16px; font-weight: 700; line-height: 1.2; text-decoration: none; padding: 15px 32px; border-radius: 999px;">${ctaLabel}</a>
                </td>
              </tr>`
    : '';
  const codeBlock = code
    ? `
              <tr>
                <td align="center" style="padding: 6px 0 20px 0;">
                  <div style="display: inline-block; background-color: #0b0716; border: 1px solid #3a2f66; border-radius: 14px; padding: 16px 26px; color: #ffffff; font-size: 30px; font-weight: 800; letter-spacing: 8px; font-family: 'Courier New', Courier, monospace;">${code}</div>
                </td>
              </tr>`
    : '';
  const afterBlock = after
    ? `
              <tr>
                <td style="padding: 0 0 12px 0; color: #b9b2d9; font-size: 14px; line-height: 1.6;">${after}</td>
              </tr>`
    : '';
  const linkBlock = ctaUrl
    ? `
              <tr>
                <td style="padding: 6px 0 0 0; color: #8f87b3; font-size: 12px; line-height: 1.5; word-break: break-all;">
                  Button funktioniert nicht? Kopiere diesen Link in deinen Browser:<br />
                  <a href="${ctaUrl}" target="_blank" rel="noreferrer" style="color: #b6a8ff;">${ctaUrl}</a>
                </td>
              </tr>`
    : '';
  const noteBlock = note
    ? `
              <tr>
                <td style="padding: 18px 0 0 0; color: #8f87b3; font-size: 12px; line-height: 1.6;">${note}</td>
              </tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${heading}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #0b0716; color: #f4f1ff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
    <div style="display: none; max-height: 0; overflow: hidden; opacity: 0;">${PREVIEW}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #0b0716; padding: 32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width: 560px; background-color: #17122b; border: 1px solid #2d2452; border-radius: 20px; padding: 32px 28px;">
            <tr>
              <td style="padding: 0 0 18px 0;">
                <span style="font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: -0.2px;">StarYak <span style="color: #b6a8ff;">Chat</span></span>
              </td>
            </tr>
            <tr>
              <td style="padding: 0 0 12px 0; color: #ffffff; font-size: 24px; font-weight: 800; line-height: 1.25;">${heading}</td>
            </tr>
            <tr>
              <td style="padding: 0 0 22px 0; color: #cfc8ea; font-size: 15px; line-height: 1.65;">${intro}</td>
            </tr>${codeBlock}${button}${afterBlock}${linkBlock}${noteBlock}
            <tr>
              <td style="padding: 24px 0 0 0; border-top: 1px solid #2d2452; color: #8f87b3; font-size: 12px; line-height: 1.6;">
                StarYak Studios Entwicklungen · www.staryak.chat<br />
                Diese E-Mail wurde automatisch versendet. Bitte antworte nicht darauf.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

const templates = {
  confirmation: {
    subject: 'Bestätige deine E-Mail-Adresse für StarYak Chat',
    html: layout({
      heading: 'Bestätige deine E-Mail-Adresse',
      intro:
        'Willkommen bei StarYak Chat! Bitte bestätige deine E-Mail-Adresse, damit du dich anmelden und mit deinen Kontakten schreiben kannst.',
      ctaLabel: 'E-Mail bestätigen',
      ctaUrl: '{{ .ConfirmationURL }}',
      after: 'Der Link ist nur begrenzt gültig und kann nur einmal verwendet werden.',
      note: 'Du hast dich nicht registriert? Dann ignoriere diese E-Mail einfach.',
    }),
  },
  recovery: {
    subject: 'Passwort für StarYak Chat zurücksetzen',
    html: layout({
      heading: 'Passwort zurücksetzen',
      intro:
        'Wir haben eine Anfrage erhalten, das Passwort für dein StarYak-Chat-Konto zurückzusetzen. Klicke auf den Button, um ein neues Passwort zu setzen.',
      ctaLabel: 'Neues Passwort setzen',
      ctaUrl: '{{ .ConfirmationURL }}',
      after: 'Der Link ist nur begrenzt gültig und kann nur einmal verwendet werden.',
      note: 'Du hast kein neues Passwort angefordert? Dann ignoriere diese E-Mail. Dein Passwort bleibt unverändert.',
    }),
  },
  magic_link: {
    subject: 'Dein Anmeldelink für StarYak Chat',
    html: layout({
      heading: 'Dein Anmeldelink',
      intro: 'Klicke auf den Button, um dich bei StarYak Chat anzumelden. Der Link ist nur begrenzt gültig.',
      ctaLabel: 'Jetzt anmelden',
      ctaUrl: '{{ .ConfirmationURL }}',
      after: 'Der Link kann nur einmal verwendet werden.',
      note: 'Du hast keinen Anmeldelink angefordert? Dann ignoriere diese E-Mail einfach.',
    }),
  },
  email_change: {
    subject: 'Bestätige deine neue E-Mail-Adresse für StarYak Chat',
    html: layout({
      heading: 'Neue E-Mail-Adresse bestätigen',
      intro:
        'Du möchtest deine E-Mail-Adresse bei StarYak Chat ändern. Bitte bestätige die neue Adresse <strong style="color: #ffffff;">{{ .NewEmail }}</strong>.',
      ctaLabel: 'Neue E-Mail-Adresse bestätigen',
      ctaUrl: '{{ .ConfirmationURL }}',
      after: 'Der Link ist nur begrenzt gültig und kann nur einmal verwendet werden.',
      note: 'Du hast diese Änderung nicht angefordert? Dann ignoriere diese E-Mail. Deine bisherige Adresse bleibt gültig.',
    }),
  },
  invite: {
    subject: 'Einladung zu StarYak Chat',
    html: layout({
      heading: 'Du wurdest eingeladen',
      intro: 'Du wurdest eingeladen, ein Konto bei StarYak Chat zu erstellen. Klicke auf den Button, um die Einladung anzunehmen.',
      ctaLabel: 'Einladung annehmen',
      ctaUrl: '{{ .ConfirmationURL }}',
      after: 'Der Link ist nur begrenzt gültig und kann nur einmal verwendet werden.',
      note: 'Wenn du keine Einladung erwartest, ignoriere diese E-Mail einfach.',
    }),
  },
  reauthentication: {
    subject: 'Dein Bestätigungscode für StarYak Chat',
    html: layout({
      heading: 'Identität bestätigen',
      intro: 'Gib den folgenden Code ein, um deine Identität bei StarYak Chat zu bestätigen. Der Code ist nur begrenzt gültig.',
      code: '{{ .Token }}',
      note: 'Du hast diesen Code nicht angefordert? Dann ignoriere diese E-Mail und ändere vorsichtshalber dein Passwort.',
    }),
  },
};

const body = {
  site_url: SITE_URL,
  uri_allow_list: redirectUrls.join(','),
  mailer_subjects_confirmation: templates.confirmation.subject,
  mailer_templates_confirmation_content: templates.confirmation.html,
  mailer_subjects_recovery: templates.recovery.subject,
  mailer_templates_recovery_content: templates.recovery.html,
  mailer_subjects_magic_link: templates.magic_link.subject,
  mailer_templates_magic_link_content: templates.magic_link.html,
  mailer_subjects_email_change: templates.email_change.subject,
  mailer_templates_email_change_content: templates.email_change.html,
  mailer_subjects_invite: templates.invite.subject,
  mailer_templates_invite_content: templates.invite.html,
  mailer_subjects_reauthentication: templates.reauthentication.subject,
  mailer_templates_reauthentication_content: templates.reauthentication.html,
};

if (process.env.RESEND_API_KEY) {
  Object.assign(body, {
    smtp_admin_email: SENDER_EMAIL,
    smtp_host: 'smtp.resend.com',
    smtp_port: '465',
    smtp_user: 'resend',
    smtp_pass: process.env.RESEND_API_KEY,
    smtp_sender_name: SENDER_NAME,
  });
}

const response = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/config/auth`, {
  method: 'PATCH',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify(body),
});

if (!response.ok) {
  const text = await response.text();
  console.error(`Supabase antwortet mit HTTP ${response.status}: ${text.slice(0, 800)}`);
  process.exit(1);
}

console.log(
  `Aktualisiert: ${Object.keys(templates).length} E-Mail-Vorlagen, Site URL und ${redirectUrls.length} Redirect-Regeln${process.env.RESEND_API_KEY ? ' sowie Resend-SMTP' : ' (ohne SMTP, RESEND_API_KEY nicht gesetzt)'}.`
);
