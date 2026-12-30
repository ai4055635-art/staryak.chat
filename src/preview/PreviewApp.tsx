import React, { useState } from 'react';
import { Phone, UserPlus, Video } from 'lucide-react';
import type { ChatSummary, MessageRow, OutgoingMessage, PublicProfile } from '../types';
import { ChatList } from '../components/ChatList';
import { InviteCard } from '../components/InviteCard';
import { ChatShell } from '../components/ChatShell';
import type { MainTab } from '../hooks/useChatSession';
import type { GameRoom } from '../lib/games';
import { DiscordBar } from '../components/DiscordBar';
import { GamesView } from '../components/GamesView';
import { ThreadView } from '../components/ThreadView';

/**
 * Vorschau mit erfundenen Beispieldaten, nur beim Entwickeln unter /vorschau.
 * Es werden keine Daten geladen oder gesendet. Im fertigen Build ist sie nicht enthalten.
 */
const ME = 'ich';
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const chat = (patch: Partial<ChatSummary> & { id: string }): ChatSummary => ({
  kind: 'direct', title: null, avatar_url: null, last_message_at: null, starred: false, muted: false,
  archived: false, unread_count: 0, last_body: null, last_kind: 'text', last_sender_id: null,
  last_deleted: false, last_created_at: null, other_user_id: null, other_name: null, other_avatar: null,
  member_count: 2, ...patch,
});

const CHATS: ChatSummary[] = [
  chat({ id: 'a', other_user_id: 'mira', other_name: 'Mira Beispiel', starred: true, last_body: 'Schau mal: https://www.staryak.chat', last_sender_id: 'mira', last_created_at: ago(2) }),
  chat({ id: 'b', kind: 'group', title: 'Gaming am Freitag', member_count: 5, unread_count: 4, last_body: 'Wer ist heute dabei?', last_sender_id: 'tom', last_created_at: ago(26) }),
  chat({ id: 'c', other_user_id: 'tom', other_name: 'Tom Muster', last_body: 'Alles klar, bis morgen!', last_sender_id: ME, last_created_at: ago(190) }),
  chat({ id: 'd', other_user_id: 'lea', other_name: 'Lea Test', muted: true, unread_count: 12, last_body: 'Haha 😂', last_sender_id: 'lea', last_created_at: ago(1600) }),
];

const row = (id: string, chatId: string, sender: string, body: string, minutes: number): MessageRow => ({
  id, conversation_id: chatId, sender_id: sender, body, kind: 'text', created_at: ago(minutes),
});

const MESSAGES: MessageRow[] = [
  row('1', 'a', 'mira', 'Hey! Hast du die neue Version schon gesehen?', 1500),
  row('2', 'a', ME, 'Noch nicht, was ist neu?', 1498),
  row('3', 'a', 'mira', 'Die Chats sind viel übersichtlicher.', 14),
  row('4', 'a', 'mira', 'Und Links kann man jetzt direkt anklicken.', 13),
  row('5', 'a', ME, 'Sehr gut 💜', 9),
  row('6', 'a', ME, 'Ich probiere es gleich aus. Danach schreibe ich dir, ob auch am Handy alles gut lesbar ist.', 8),
  row('7', 'a', 'mira', 'Schau mal: https://www.staryak.chat', 2),
  row('8', 'b', 'mira', 'Ich bin ab 20 Uhr da.', 40),
  { ...row('12', 'b', '', 'Bin über Discord dabei!', 30), sender_id: null, guest_name: 'Nico', discord_message_id: '1' },
  row('9', 'b', 'tom', 'Wer ist heute dabei?', 26),
  row('10', 'c', ME, 'Alles klar, bis morgen!', 190),
  row('11', 'd', 'lea', 'Haha 😂', 1600),
];

const person = (id: string, display_name: string): PublicProfile => ({
  id, display_name, avatar_url: null, about: '', last_seen_at: null,
});
const PROFILES = { mira: person('mira', 'Mira Beispiel'), tom: person('tom', 'Tom Muster'), lea: person('lea', 'Lea Test') };

const room = (id: string, patch: Partial<GameRoom>): GameRoom => ({
  id, conversation_id: null, game: 'Minecraft', note: '', max_players: 5, players: 1, host_name: 'Tom Muster',
  is_host: false, joined: false, created_at: ago(5), ...patch,
});
const ROOMS = [
  room('r1', { note: 'Bauen auf dem Server, ab 20 Uhr', players: 3 }),
  room('r2', { game: 'Rocket League', max_players: 3, players: 3, host_name: 'Lea Test' }),
  room('r3', { game: 'Brawl Stars', note: 'Anfänger willkommen', is_host: true, joined: true, players: 2 }),
];

const FAILED: OutgoingMessage = {
  localId: 'x', conversationId: 'c', senderId: ME, body: 'Kommst du auch?', created_at: ago(1),
  status: 'failed', error: 'Keine Verbindung.',
};

export const PreviewApp: React.FC = () => {
  const mobile = new URLSearchParams(window.location.search).has('handy');
  const [selectedId, setSelectedId] = useState<string | null>(mobile ? null : 'a');
  const [messages, setMessages] = useState(MESSAGES);
  const [outgoing, setOutgoing] = useState<OutgoingMessage[]>([FAILED]);
  const [tab, setTab] = useState<MainTab>('chats');
  const [showDiscord, setShowDiscord] = useState(true);
  const nothing = async () => undefined;
  const selected = CHATS.find((item) => item.id === selectedId) ?? null;

  const add = (chatId: string, body: string) =>
    setMessages((prev) => [...prev, row(`n${prev.length}`, chatId, ME, body, 0)]);

  return (
    <ChatShell
      mobile={mobile}
      activeTab={tab}
      onTab={setTab}
      unreadTotal={4}
      userName="Vorschau"
      userAvatar={null}
      online
      connection="online"
      onRetry={() => undefined}
      onNew={() => undefined}
      list={
        <ChatList
          chats={CHATS}
          currentUserId={ME}
          loading={false}
          error={null}
          selectedChatId={selectedId}
          onSelect={setSelectedId}
          onCreate={() => undefined}
          onRetry={() => undefined}
        />
      }
      thread={
        selected ? (
          <ThreadView
            chat={selected}
            currentUserId={ME}
            messages={messages.filter((item) => item.conversation_id === selected.id)}
            outgoing={outgoing.filter((item) => item.conversationId === selected.id)}
            profiles={PROFILES}
            loading={false}
            error={null}
            online
            connection="online"
            hasOlder={false}
            loadingOlder={false}
            mobile={mobile}
            actions={[UserPlus, Phone, Video].map((Icon, index) => (
              <button key={index} type="button" className="sse-icon-btn" aria-label="Nur Vorschau">
                <Icon className="h-5 w-5" />
              </button>
            ))}
            notice={
              selected.kind === 'group' && showDiscord ? (
                <DiscordBar
                  chatId={selected.id}
                  status={{ application_id: '1', can_manage: true, connected: false, channel_name: null, has_error: false }}
                  error={null}
                  onRefresh={nothing}
                  onClose={() => setShowDiscord(false)}
                />
              ) : null
            }
            onBack={() => setSelectedId(null)}
            onLoadOlder={() => undefined}
            onReload={() => undefined}
            onSend={(text) => add(selected.id, text)}
            onRetry={(id) => {
              const item = outgoing.find((entry) => entry.localId === id);
              if (item) add(item.conversationId, item.body);
              setOutgoing((prev) => prev.filter((entry) => entry.localId !== id));
            }}
            onDiscard={(id) => setOutgoing((prev) => prev.filter((entry) => entry.localId !== id))}
          />
        ) : null
      }
      games={
        <GamesView
          rooms={ROOMS}
          loading={false}
          error={null}
          onReload={() => undefined}
          onCreate={nothing}
          onOpen={nothing}
          onClose={nothing}
          onReport={nothing}
        />
      }
      profile={
        <div className="mx-auto max-w-xl overflow-y-auto p-5">
          <InviteCard username="vorschau" sample={{ joined: 3, active: 2, friends: [
            { name: 'Lea Test', active: true }, { name: 'Tom Test', active: true }, { name: 'Mia Test', active: false },
          ] }} />
        </div>
      }
    />
  );
};
