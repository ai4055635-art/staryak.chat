import { ChatMessage, ExpenseEntry, StarYakStore } from '../types';
import { INITIAL_STORE } from '../data/initialData';

const STORAGE_KEY = 'staryak_chat_store_v2';
const LEGACY_SAMPLE_CHAT_IDS = new Set([
  'chat-lena',
  'chat-familie',
  'chat-tim',
  'chat-nora',
  'chat-jonas',
  'chat-ben',
  'chat-news',
]);

export function loadStore(): StarYakStore {
  try {
    localStorage.removeItem('staryak_chat_store_v1');
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STORE;
    const parsed = JSON.parse(raw) as Partial<StarYakStore>;
    if (!parsed || !Array.isArray(parsed.chats) || !parsed.profile) {
      return INITIAL_STORE;
    }
    const cleanedChats = parsed.chats.filter((c) => !LEGACY_SAMPLE_CHAT_IDS.has(c.id));
    const store: StarYakStore = {
      profile: { ...INITIAL_STORE.profile, ...parsed.profile },
      chats: cleanedChats,
      yakiMessages: Array.isArray(parsed.yakiMessages) ? parsed.yakiMessages : [],
    };
    if (cleanedChats.length !== parsed.chats.length) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    }
    return store;
  } catch {
    return INITIAL_STORE;
  }
}

export function saveStore(store: StarYakStore): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage quota exceeded - ignore gracefully
  }
}

export function clearStore(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function formatTimeNow(): string {
  const d = new Date();
  return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
}

export function formatVoiceDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export interface Settlement {
  from: string;
  to: string;
  amount: number;
}

export function calculateExpensesSummary(
  messages: ChatMessage[],
  myLabel = 'Ich'
): { total: number; settlements: Settlement[]; count: number } {
  const expenses: ExpenseEntry[] = messages
    .filter((m) => !m.deletedForAll && m.type === 'expense' && m.expense)
    .map((m) => m.expense!);

  if (expenses.length === 0) {
    return { total: 0, settlements: [], count: 0 };
  }

  const balances: Record<string, number> = {};
  let total = 0;

  for (const exp of expenses) {
    total += exp.amount;
    const members = exp.splitBetween.length > 0 ? exp.splitBetween : [myLabel];
    const share = exp.amount / members.length;

    balances[exp.paidBy] = (balances[exp.paidBy] || 0) + exp.amount;
    for (const member of members) {
      balances[member] = (balances[member] || 0) - share;
    }
  }

  const debtors: Array<{ name: string; amount: number }> = [];
  const creditors: Array<{ name: string; amount: number }> = [];

  for (const [name, bal] of Object.entries(balances)) {
    if (bal < -0.01) debtors.push({ name, amount: -bal });
    else if (bal > 0.01) creditors.push({ name, amount: bal });
  }

  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const settlements: Settlement[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if (pay > 0.01) {
      settlements.push({
        from: debtors[i].name,
        to: creditors[j].name,
        amount: Math.round(pay * 100) / 100,
      });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount < 0.01) i++;
    if (creditors[j].amount < 0.01) j++;
  }

  return { total: Math.round(total * 100) / 100, settlements, count: expenses.length };
}

export function downloadICSFile(title: string, dateISO: string, location: string): void {
  const parsed = new Date(dateISO);
  const start = isNaN(parsed.getTime()) ? new Date() : parsed;
  const end = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const fmt = (d: Date) =>
    d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//StarYak Chat//DE',
    'BEGIN:VEVENT',
    `UID:staryak-${Date.now()}@staryak.chat`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${title.replace(/\n/g, ' ')}`,
    `LOCATION:${location.replace(/\n/g, ' ')}`,
    'DESCRIPTION:Erstellt mit StarYak Chat',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');

  const safeSlug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '') || 'termin';

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeSlug}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// AES-GCM encrypted JSON backup using Web Crypto API
async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt.buffer as ArrayBuffer,
      iterations: 100000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function exportEncryptedBackup(store: StarYakStore, passphrase: string): Promise<string> {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const data = enc.encode(JSON.stringify(store));
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    data
  );

  return JSON.stringify(
    {
      app: 'StarYak Chat',
      version: 1,
      encrypted: true,
      exportedAt: new Date().toISOString(),
      salt: toBase64(salt),
      iv: toBase64(iv),
      payload: toBase64(new Uint8Array(cipherBuffer)),
    },
    null,
    2
  );
}

export async function importEncryptedBackup(jsonText: string, passphrase: string): Promise<StarYakStore> {
  const parsed = JSON.parse(jsonText) as {
    encrypted?: boolean;
    salt?: string;
    iv?: string;
    payload?: string;
    chats?: unknown;
    profile?: unknown;
  };

  if (parsed.encrypted && parsed.salt && parsed.iv && parsed.payload) {
    const salt = fromBase64(parsed.salt);
    const iv = fromBase64(parsed.iv);
    const payload = fromBase64(parsed.payload);
    const key = await deriveKey(passphrase, salt);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      key,
      payload.buffer as ArrayBuffer
    );
    const decoded = new TextDecoder().decode(plainBuffer);
    const store = JSON.parse(decoded) as StarYakStore;
    if (!store.profile || !Array.isArray(store.chats)) {
      throw new Error('Ungültiges Backup-Format.');
    }
    return store;
  }

  if (parsed.profile && Array.isArray(parsed.chats)) {
    return parsed as unknown as StarYakStore;
  }

  throw new Error('Backup-Datei konnte nicht erkannt werden.');
}
