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
  const data = (await res.json().catch(() => ({}))) as SendParentalOtpResult;
  if (!res.ok) {
    return {
      sent: false,
      error: data.error || `Versand fehlgeschlagen (${res.status}).`,
    };
  }
  return data;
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
    expiresAt?: number;
    confirmationUrl?: string;
    emailId?: string;
    error?: string;
  };
  if (!res.ok) {
    return {
      sent: false,
      error: data.error || `Versand fehlgeschlagen (${res.status}).`,
    };
  }
  return {
    sent: Boolean(data.sent),
    token: data.token,
    expiresAt: data.expiresAt,
    confirmationUrl: data.confirmationUrl,
    emailId: data.emailId,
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
    childName: data.childName,
    termsVersion: data.termsVersion,
    verifiedAt: data.verifiedAt,
  };
}

export async function checkMyParentConsentStatus(
  idToken: string
): Promise<{
  status: 'waiting_for_parent' | 'approved' | 'rejected' | 'expired_deleted' | 'unknown';
  termsVersion?: string;
  verifiedAt?: number;
  expiresAt?: number;
  error?: string;
}> {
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
