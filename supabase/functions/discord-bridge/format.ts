// Reine Hilfsfunktionen der Discord-Brücke, ohne Netzwerk. Getestet in web/tests/discord-format.test.ts.

export interface DiscordMessage {
  id: string;
  type: number;
  content: string;
  webhook_id?: string;
  author: { username: string; global_name?: string | null; bot?: boolean };
  mentions?: Array<{ id: string; username: string; global_name?: string | null }>;
  attachments?: Array<{ url: string }>;
}

export interface ImportMessage {
  id: string;
  name: string;
  body: string;
}

/** Discord-Nachricht für StarYak lesbar machen. null = nicht übernehmen (Bot, Systemmeldung, leer). */
export function toImport(message: DiscordMessage): ImportMessage | null {
  // 0 = normale Nachricht, 19 = Antwort. Bots auslassen, sonst entsteht eine Endlosschleife.
  if (message.author.bot || message.webhook_id || (message.type !== 0 && message.type !== 19)) return null;
  const names = new Map((message.mentions ?? []).map((user) => [user.id, user.global_name || user.username]));
  const text = message.content
    .replace(/<@!?(\d+)>/g, (_, id: string) => `@${names.get(id) ?? 'jemand'}`)
    .replace(/<a?(:\w+:)\d+>/g, '$1');
  const body = [text, ...(message.attachments ?? []).map((file) => file.url)].join('\n').trim();
  if (!body) return null;
  return { id: message.id, name: message.author.global_name || message.author.username, body };
}

/** Nachricht für Discord: Name fett davor, in Stücke bis 2000 Zeichen geteilt. */
export function toDiscord(name: string, body: string): string[] {
  const safeName = name.replace(/[\\*_`~|>\n]/g, '').trim() || 'StarYak';
  const chars = Array.from(`**${safeName}:** ${body}`);
  const parts: string[] = [];
  // 1900 lässt Platz für Emojis, die Discord länger zählt.
  for (let i = 0; i < chars.length; i += 1900) parts.push(chars.slice(i, i + 1900).join(''));
  return parts;
}

export function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length % 2 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** Prüft, ob eine Anfrage wirklich von Discord kommt. */
export async function verifySignature(
  publicKey: string,
  signature: string,
  timestamp: string,
  body: string
): Promise<boolean> {
  const keyBytes = hexToBytes(publicKey);
  const signatureBytes = hexToBytes(signature);
  if (keyBytes?.length !== 32 || signatureBytes?.length !== 64) return false;
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'Ed25519' }, false, ['verify']);
  return crypto.subtle.verify({ name: 'Ed25519' }, key, signatureBytes, new TextEncoder().encode(timestamp + body));
}
