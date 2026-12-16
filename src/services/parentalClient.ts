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
