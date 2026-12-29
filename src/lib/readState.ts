import type { ChatSummary } from '../types';

/**
 * Merkt sich pro Gerät, bis wann ein Chat gelesen wurde.
 * Die Datenbank liefert unread_count anhand von last_read_at, bietet dem Client
 * aber keine Funktion zum Zurücksetzen. Deshalb wird der Stand lokal geführt.
 */
const keyFor = (userId: string) => `staryak-read:${userId}`;

export type ReadMap = Record<string, number>;

export function loadReadMap(userId: string): ReadMap {
  try {
    const raw = window.localStorage.getItem(keyFor(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as ReadMap) : {};
  } catch {
    return {};
  }
}

export function saveReadMap(userId: string, map: ReadMap): void {
  try {
    window.localStorage.setItem(keyFor(userId), JSON.stringify(map));
  } catch {
    // Ohne Speicher gilt der Stand nur bis zum Neuladen.
  }
}

export function lastActivity(chat: ChatSummary): number {
  const value = Date.parse(chat.last_created_at ?? chat.last_message_at ?? '');
  return Number.isNaN(value) ? 0 : value;
}

export function applyReadMap(chats: ChatSummary[], map: ReadMap): ChatSummary[] {
  return chats.map((chat) =>
    chat.unread_count > 0 && (map[chat.id] ?? 0) >= lastActivity(chat)
      ? { ...chat, unread_count: 0 }
      : chat
  );
}
