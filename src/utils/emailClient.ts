export interface EmailServerStatus {
  connected: boolean;
  reachable: boolean;
  fromEmail: string;
  domainVerified?: boolean;
  error?: string;
}

async function fetchWithRetry(
  url: string,
  options?: RequestInit,
  retries = 1
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url, options);
      if (response.status >= 502 && response.status <= 504 && attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        continue;
      }
      return response;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        continue;
      }
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('Mail-Server vorübergehend nicht erreichbar.');
}

export async function safeJson<T>(res: Response): Promise<T | null> {
  try {
    const text = await res.text();
    if (!text) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export async function fetchEmailServerStatus(verify = false): Promise<EmailServerStatus> {
  const url = verify ? '/api/email/status?verify=1' : '/api/email/status';
  const res = await fetchWithRetry(url, { cache: 'no-store' }, 2);
  const data = await safeJson<Partial<EmailServerStatus>>(res);
  if (!res.ok || !data) {
    throw new Error('Status vom E-Mail-Server konnte nicht abgerufen werden.');
  }
  return {
    connected: Boolean(data.connected),
    reachable: data.reachable ?? Boolean(data.connected),
    fromEmail: data.fromEmail || 'onboarding@resend.dev',
    domainVerified: data.domainVerified,
    error: data.error,
  };
}

export async function reconnectEmailServer(): Promise<EmailServerStatus> {
  const res = await fetchWithRetry('/api/email/reconnect', { method: 'POST' }, 1);
  const data = await safeJson<Partial<EmailServerStatus>>(res);
  if (!data) {
    throw new Error('Verbindung zum Mail-Server konnte nicht wiederhergestellt werden.');
  }
  return {
    connected: Boolean(data.connected),
    reachable: Boolean(data.reachable),
    fromEmail: data.fromEmail || 'onboarding@resend.dev',
    domainVerified: data.domainVerified,
    error: data.error,
  };
}

export async function postEmailApi<T extends { error?: string }>(
  endpoint: '/api/email/send' | '/api/email/invite' | '/api/auth/request-code' | '/api/auth/verify-code',
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const res = await fetchWithRetry(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    1
  );
  const data = await safeJson<T>(res);
  return { ok: res.ok, status: res.status, data };
}
