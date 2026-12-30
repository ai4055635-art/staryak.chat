import React, { useState } from 'react';
import { Flag, Gamepad2, Loader2, Plus, Users } from 'lucide-react';
import type { GameRoom, NewGameRoom } from '../lib/games';
import { Alert, EmptyState, ErrorState, LoadingState } from './StateViews';

const IDEAS = ['Minecraft', 'Fortnite', 'Roblox', 'Valorant', 'EA FC', 'Rocket League', 'Brawl Stars', 'Among Us'];

export interface GamesViewProps {
  rooms: GameRoom[];
  loading: boolean;
  error: string | null;
  onReload: () => void;
  onCreate: (room: NewGameRoom) => Promise<void>;
  onOpen: (room: GameRoom) => Promise<void>;
  onClose: (room: GameRoom) => Promise<void>;
  onReport: (room: GameRoom) => Promise<void>;
}

/** Spielrunden finden und erstellen. Reine Darstellung, alle Daten kommen von außen. */
export const GamesView: React.FC<GamesViewProps> = ({ rooms, loading, error, onReload, ...actions }) => {
  const [creating, setCreating] = useState(false);
  const [game, setGame] = useState('');
  const [note, setNote] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(5);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);

  const run = async (key: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setFailure(null);
    try {
      await task();
      setReporting(null);
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Das hat nicht geklappt.');
    } finally {
      setBusy(null);
    }
  };

  const needle = filter.trim().toLowerCase();
  const visible = needle ? rooms.filter((room) => room.game.toLowerCase().includes(needle)) : rooms;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-snow">Wer spielt gerade?</h1>
          <p className="text-sm text-mist">Finde Mitspieler und schreib sofort im Gruppenchat.</p>
        </div>
        {!creating ? (
          <button type="button" onClick={() => setCreating(true)} className="sse-btn-primary sy-tap">
            <Plus className="h-4 w-4" />
            Runde erstellen
          </button>
        ) : null}
      </header>

      {failure ? <Alert tone="error">{failure}</Alert> : null}

      {creating ? (
        <form
          className="sse-card flex flex-col gap-4 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            void run('neu', async () => {
              await actions.onCreate({ game, note, maxPlayers });
              setCreating(false);
              setGame('');
              setNote('');
            });
          }}
        >
          <div>
            <label className="sse-input-label" htmlFor="game-name">
              Spiel
            </label>
            <input
              id="game-name"
              list="game-ideas"
              value={game}
              onChange={(event) => setGame(event.target.value)}
              className="sse-input"
              placeholder="Zum Beispiel Minecraft"
              minLength={2}
              maxLength={40}
              required
            />
            <datalist id="game-ideas">
              {IDEAS.map((idea) => (
                <option key={idea} value={idea} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="sse-input-label" htmlFor="game-note">
              Notiz (freiwillig)
            </label>
            <input
              id="game-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="sse-input"
              placeholder="Zum Beispiel: PS5, ab 20 Uhr, Anfänger willkommen"
              maxLength={140}
            />
          </div>
          <div>
            <label className="sse-input-label" htmlFor="game-max">
              Spieler höchstens
            </label>
            <input
              id="game-max"
              type="number"
              inputMode="numeric"
              value={maxPlayers || ''}
              onChange={(event) => setMaxPlayers(Number(event.target.value))}
              className="sse-input max-w-32"
              min={2}
              max={50}
              required
            />
          </div>
          <p className="text-xs leading-relaxed text-mist">
            Alle angemeldeten Nutzer sehen die Runde und deinen Namen. Sie verschwindet nach 6 Stunden, der Chat bleibt.
            Schreib keine Adresse oder Telefonnummer hinein.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={Boolean(busy)} className="sse-btn-primary sy-tap">
              {busy === 'neu' ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Runde starten
            </button>
            <button type="button" onClick={() => setCreating(false)} className="sse-btn-ghost sy-tap">
              Abbrechen
            </button>
          </div>
        </form>
      ) : null}

      {rooms.length > 3 ? (
        <input
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Nach Spiel suchen"
          aria-label="Nach Spiel suchen"
          className="sse-input"
        />
      ) : null}

      {loading && rooms.length === 0 ? (
        <LoadingState label="Runden werden geladen…" />
      ) : error && rooms.length === 0 ? (
        <ErrorState title="Runden konnten nicht geladen werden" text={error} onRetry={onReload} />
      ) : visible.length === 0 ? (
        creating ? null : (
          <EmptyState
            icon={Gamepad2}
            title={needle ? 'Keine Runde für dieses Spiel' : 'Gerade ist keine Runde offen'}
            text="Erstelle eine Runde. Mit dem Gast-Link im Chat holst du auch Freunde ohne Konto dazu."
          />
        )
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((room) => {
            const full = room.players >= room.max_players && !room.joined;
            return (
              <li key={room.id} className="sse-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-extrabold text-snow [overflow-wrap:anywhere]">{room.game}</h2>
                  {room.note ? <p className="text-sm text-snow [overflow-wrap:anywhere]">{room.note}</p> : null}
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-mist">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      {room.players} von {room.max_players}
                    </span>
                    <span>von {room.is_host ? 'dir' : room.host_name}</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {reporting === room.id ? (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void run(room.id, () => actions.onReport(room))}
                        className="sse-btn-secondary sy-tap"
                      >
                        Melden und ausblenden
                      </button>
                      <button type="button" onClick={() => setReporting(null)} className="sse-btn-ghost sy-tap">
                        Abbrechen
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={full || Boolean(busy)}
                        onClick={() => void run(room.id, () => actions.onOpen(room))}
                        className={`${room.joined ? 'sse-btn-secondary' : 'sse-btn-primary'} sy-tap disabled:opacity-50`}
                      >
                        {busy === room.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        {room.joined ? 'Chat öffnen' : full ? 'Voll' : 'Mitspielen'}
                      </button>
                      {room.is_host ? (
                        <button
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() => void run(room.id, () => actions.onClose(room))}
                          className="sse-btn-ghost sy-tap"
                        >
                          Beenden
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setReporting(room.id)}
                          className="sse-icon-btn sy-tap"
                          aria-label={`Runde ${room.game} von ${room.host_name} melden`}
                          title="Melden"
                        >
                          <Flag className="h-4 w-4" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
