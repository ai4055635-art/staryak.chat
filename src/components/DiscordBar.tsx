import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, X } from 'lucide-react';
import { createDiscordCode, disconnectDiscord, discordInviteUrl, type DiscordStatus } from '../lib/discord';

export interface DiscordBarProps {
  chatId: string;
  status: DiscordStatus | null;
  error: string | null;
  onRefresh: () => Promise<void>;
  onClose: () => void;
}

/** Verbindet eine Gruppe in drei Schritten mit einem Discord-Kanal. */
export const DiscordBar: React.FC<DiscordBarProps> = ({ chatId, status, error, onRefresh, onClose }) => {
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const connected = Boolean(status?.connected);

  // Nach dem Erstellen des Codes selbst merken, wenn Discord verbunden ist.
  useEffect(() => {
    if (!code || connected) return;
    const timer = window.setInterval(() => void onRefresh(), 4000);
    return () => window.clearInterval(timer);
  }, [code, connected, onRefresh]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    try {
      await task();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Das hat nicht geklappt.');
    } finally {
      setBusy(false);
    }
  };

  const command = `/staryak verbinden code:${code ?? ''}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailure('Kopieren ging nicht. Bitte tippe den Befehl in Discord ein.');
    }
  };

  const body = () => {
    if (!status) {
      return error ? (
        <button type="button" onClick={() => void onRefresh()} className="sse-btn-secondary sy-tap self-start">
          Erneut laden
        </button>
      ) : (
        <p className="text-sm text-mist">Wird geladen…</p>
      );
    }
    if (status.connected) {
      return (
        <>
          <p className="text-sm text-mist">
            Verbunden mit <strong className="text-snow">#{status.channel_name}</strong>. Nachrichten aus dieser Gruppe
            stehen auch in Discord, und umgekehrt.
          </p>
          {status.has_error ? (
            <p className="text-sm text-danger" role="alert">
              Gerade kommt nichts an. Darf der Bot den Kanal noch sehen und dort schreiben?
            </p>
          ) : null}
          {status.can_manage ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await disconnectDiscord(chatId);
                  setCode(null);
                  await onRefresh();
                })
              }
              className="sse-btn-ghost sy-tap self-start"
            >
              Verbindung trennen
            </button>
          ) : null}
        </>
      );
    }
    if (!status.can_manage) {
      return <p className="text-sm text-mist">Nur Gruppen-Admins können diese Gruppe mit Discord verbinden.</p>;
    }
    if (!status.application_id) {
      return (
        <p className="text-sm text-mist">
          Der StarYak-Bot ist noch nicht eingeschaltet. Bis dahin kannst du den Gast-Link in Discord teilen. Damit
          schreiben deine Freunde im Browser mit, ohne etwas zu installieren.
        </p>
      );
    }
    return (
      <ol className="flex list-decimal flex-col gap-3 pl-5 text-sm text-mist">
        <li>
          <a
            href={discordInviteUrl(status.application_id)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 font-bold text-brand-soft hover:underline"
          >
            Bot auf deinen Discord-Server einladen
            <ExternalLink className="h-4 w-4" />
          </a>
        </li>
        <li>
          {code ? (
            <span className="flex flex-wrap items-center gap-2">
              Schreib das in den Discord-Kanal:
              <code className="select-all rounded-lg border border-line bg-night px-2 py-1 text-snow [overflow-wrap:anywhere]">
                {command}
              </code>
              <button type="button" onClick={() => void copy()} className="sse-btn-secondary sy-tap">
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Kopiert' : 'Kopieren'}
              </button>
            </span>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(async () => setCode(await createDiscordCode(chatId)))}
              className="sse-btn-primary sy-tap"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Code holen
            </button>
          )}
        </li>
        <li>
          {code ? 'Warten auf Discord… Der Code gilt 30 Minuten.' : 'Fertig: Ihr schreibt zusammen, jeder in seiner App.'}
        </li>
      </ol>
    );
  };

  return (
    <section className="flex shrink-0 gap-2 border-b border-line bg-night-2 px-3 py-3 sm:px-5" aria-label="Discord">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="text-sm font-extrabold text-snow">Mit Discord verbinden</h3>
        {body()}
        {failure || (error && !status) ? (
          <p className="text-sm text-danger" role="alert">
            {failure ?? error}
          </p>
        ) : null}
      </div>
      <button type="button" onClick={onClose} className="sse-icon-btn sy-tap" aria-label="Discord schließen">
        <X className="h-5 w-5" />
      </button>
    </section>
  );
};
