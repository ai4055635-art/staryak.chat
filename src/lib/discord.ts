import { supabase } from './supabase';
import { mapDataError } from './errors';
import { withTimeout } from './async';

export interface DiscordStatus {
  application_id: string | null;
  can_manage: boolean;
  connected: boolean;
  channel_name: string | null;
  has_error: boolean;
}

async function call<T>(name: string, chatId: string, fallback: string): Promise<T> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(supabase.rpc(name, { p_conversation_id: chatId }));
  if (error) throw new Error(mapDataError(error, fallback));
  return data as T;
}

export const getDiscordStatus = (chatId: string) =>
  call<DiscordStatus>('sy_discord_status', chatId, 'Discord-Status konnte nicht geladen werden.');
export const createDiscordCode = (chatId: string) =>
  call<string>('sy_discord_code', chatId, 'Der Code konnte nicht erstellt werden.');
export const disconnectDiscord = (chatId: string) =>
  call<null>('sy_discord_disconnect', chatId, 'Discord konnte nicht getrennt werden.');

/** Einladung mit genau drei Rechten: Kanal sehen, Nachrichten senden, Verlauf lesen. */
export const discordInviteUrl = (applicationId: string) =>
  `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(applicationId)}&permissions=68608&scope=bot%20applications.commands`;
