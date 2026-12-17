import React, { useState } from 'react';
import { Hash, Plus, RefreshCw, Users } from 'lucide-react';
import type { Channel } from '../types';
import { useCommunityMembers } from '../hooks/useCommunityMembers';
import { formatRelative } from '../lib/format';
import { Avatar } from './Avatar';
import { CreateChannelDialog } from './CreateChannelDialog';
import { EmptyState, ErrorState } from './StateViews';

interface CommunityPanelProps {
  channels: Channel[];
  channelsLoading: boolean;
  channelsError: string | null;
  onRetryChannels: () => void;
  onOpenChannel: (channelId: string) => void;
  onCreateChannel: (name: string, description: string) => Promise<Channel>;
  currentUserId: string | null;
  variant: 'web' | 'mobile';
}

export const CommunityPanel: React.FC<CommunityPanelProps> = ({
  channels,
  channelsLoading,
  channelsError,
  onRetryChannels,
  onOpenChannel,
  onCreateChannel,
  currentUserId,
}) => {
  const [showCreate, setShowCreate] = useState(false);
  const { members, loading: membersLoading, error: membersError, reload } =
    useCommunityMembers(true);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-brand-soft">
            Community
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-snow">
            Räume & Mitglieder
          </h1>
          <p className="mt-1 text-sm text-mist">
            Alle Räume und Profile werden live aus Supabase geladen.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="sse-btn-primary sy-tap"
        >
          <Plus className="h-4 w-4" />
          Neuer Raum
        </button>
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-soft">
            Räume <span className="ml-1 font-bold text-mist">({channels.length})</span>
          </h2>
        </div>

        {channelsLoading ? (
          <div className="grid gap-3 sm:grid-cols-2" aria-label="Räume werden geladen">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="sse-card flex flex-col gap-3 p-4">
                <div className="sse-skeleton h-5 w-1/2" />
                <div className="sse-skeleton h-3 w-4/5" />
                <div className="sse-skeleton h-3 w-1/3" />
              </div>
            ))}
          </div>
        ) : channelsError ? (
          <div className="sse-card">
            <ErrorState
              title="Räume konnten nicht geladen werden"
              text={channelsError}
              onRetry={onRetryChannels}
            />
          </div>
        ) : channels.length === 0 ? (
          <div className="sse-card">
            <EmptyState
              icon={Hash}
              title="Noch keine Räume"
              text="Es gibt noch keine Kanäle in Supabase. Erstelle den ersten Raum für die Community."
              action={
                <button
                  type="button"
                  onClick={() => setShowCreate(true)}
                  className="sse-btn-primary sy-tap"
                >
                  <Plus className="h-4 w-4" />
                  Ersten Raum erstellen
                </button>
              }
            />
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {channels.map((channel) => (
              <button
                key={channel.id}
                type="button"
                onClick={() => onOpenChannel(channel.id)}
                className="sse-card sy-tap group flex flex-col gap-2 p-4 text-left transition-colors hover:border-line-strong"
              >
                <span className="flex items-center gap-2.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-brand/15 text-brand-soft">
                    <Hash className="h-4 w-4" />
                  </span>
                  <span className="truncate text-sm font-bold text-snow">{channel.name}</span>
                </span>
                <span className="line-clamp-2 min-h-[2.5rem] text-xs leading-relaxed text-mist">
                  {channel.description || 'Keine Beschreibung'}
                </span>
                <span className="flex items-center justify-between text-[11px] text-mist">
                  <span>Erstellt am {new Date(channel.created_at).toLocaleDateString('de-DE')}</span>
                  <span className="font-bold text-brand-soft transition-colors group-hover:text-snow">
                    Chat öffnen →
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold uppercase tracking-wider text-brand-soft">
            Mitglieder <span className="ml-1 font-bold text-mist">({members.length})</span>
          </h2>
          <button
            type="button"
            onClick={reload}
            className="sse-icon-btn sy-tap"
            aria-label="Mitglieder aktualisieren"
            title="Mitglieder aktualisieren"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>

        {membersLoading ? (
          <div className="sse-card flex flex-col gap-3 p-4" aria-label="Mitglieder werden geladen">
            {[0, 1, 2].map((item) => (
              <div key={item} className="flex items-center gap-3">
                <div className="sse-skeleton h-10 w-10 rounded-full" />
                <div className="flex flex-1 flex-col gap-2">
                  <div className="sse-skeleton h-3.5 w-1/3" />
                  <div className="sse-skeleton h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : membersError ? (
          <div className="sse-card">
            <ErrorState
              title="Mitglieder konnten nicht geladen werden"
              text={membersError}
              onRetry={reload}
            />
          </div>
        ) : members.length === 0 ? (
          <div className="sse-card">
            <EmptyState
              icon={Users}
              title="Noch keine Mitglieder"
              text="Sobald sich Nutzer registrieren, erscheinen ihre Supabase-Profile hier."
            />
          </div>
        ) : (
          <div className="sse-card divide-y divide-line overflow-hidden">
            {members.map((member) => (
              <div key={member.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar name={member.display_name} src={member.avatar_url} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-bold text-snow">
                      {member.display_name || 'Ohne Namen'}
                    </p>
                    {member.id === currentUserId ? <span className="sse-badge">Du</span> : null}
                  </div>
                  <p className="truncate text-xs text-mist">
                    {member.about || 'Kein Profiltext'}
                  </p>
                </div>
                <span className="hidden shrink-0 text-[11px] text-mist sm:block">
                  Zuletzt gesehen {formatRelative(member.last_seen_at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <CreateChannelDialog
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreate={onCreateChannel}
      />
    </div>
  );
};
