import { supabase } from './supabase';
import { mapDataError } from './errors';
import { withTimeout } from './async';

export interface GameRoom {
  id: string;
  /** Nur gesetzt, wenn man schon dabei ist. */
  conversation_id: string | null;
  game: string;
  note: string;
  max_players: number;
  players: number;
  host_name: string;
  is_host: boolean;
  joined: boolean;
  created_at: string;
}

export interface NewGameRoom {
  game: string;
  note: string;
  maxPlayers: number;
}

async function call<T>(name: string, args: Record<string, unknown>, fallback: string): Promise<T> {
  if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
  const { data, error } = await withTimeout(supabase.rpc(name, args));
  if (error) throw new Error(mapDataError(error, fallback));
  return data as T;
}

export const listGameRooms = async () =>
  (await call<GameRoom[] | null>('sy_game_rooms', {}, 'Runden konnten nicht geladen werden.')) ?? [];
export const createGameRoom = (room: NewGameRoom) =>
  call<string>(
    'sy_create_game_room',
    { p_game: room.game, p_note: room.note, p_max_players: room.maxPlayers },
    'Die Runde konnte nicht erstellt werden.'
  );
export const joinGameRoom = (id: string) =>
  call<string>('sy_join_game_room', { p_id: id }, 'Beitreten hat nicht geklappt.');
export const closeGameRoom = (id: string) =>
  call<null>('sy_close_game_room', { p_id: id }, 'Die Runde konnte nicht beendet werden.');
export const reportGameRoom = (id: string) =>
  call<null>('sy_report_game_room', { p_id: id }, 'Melden hat nicht geklappt.');
