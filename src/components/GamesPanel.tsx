import React, { useCallback, useEffect, useState } from 'react';
import {
  closeGameRoom,
  createGameRoom,
  joinGameRoom,
  listGameRooms,
  reportGameRoom,
  type GameRoom,
} from '../lib/games';
import { GamesView } from './GamesView';

const REFRESH_MS = 20_000;

/** Verbindet die Spielrunden mit der Datenbank. */
export const GamesPanel: React.FC<{ onOpenChat: (chatId: string) => void }> = ({ onOpenChat }) => {
  const [rooms, setRooms] = useState<GameRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRooms(await listGameRooms());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Runden konnten nicht geladen werden.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  return (
    <GamesView
      rooms={rooms}
      loading={loading}
      error={error}
      onReload={() => void load()}
      onCreate={async (room) => onOpenChat(await createGameRoom(room))}
      onOpen={async (room) => onOpenChat(room.conversation_id ?? (await joinGameRoom(room.id)))}
      onClose={async (room) => {
        await closeGameRoom(room.id);
        await load();
      }}
      onReport={async (room) => {
        await reportGameRoom(room.id);
        await load();
      }}
    />
  );
};
