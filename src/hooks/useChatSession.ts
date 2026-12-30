import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../state/AuthContext';
import { useChats } from './useChats';
import { useNetworkStatus } from './useNetworkStatus';
import { onAppResume } from '../lib/appResume';
import { promptPushAfterLogin, syncPushSubscription } from '../lib/push';
import { claimPendingGuestRoom, clearPendingClaim, loadPendingClaim } from '../lib/guest';
import { showsGames } from '../lib/modes';
import { applyReadMap, lastActivity, loadReadMap, saveReadMap, type ReadMap } from '../lib/readState';

export type MainTab = 'chats' | 'games' | 'profile';

/** Gemeinsame Logik für Web- und Handy-Ansicht: Chats, Auswahl, Gelesen-Stand, Push, Gast-Raum. */
export function useChatSession() {
  const { status, user, profile, profileLoading } = useAuth();
  const online = useNetworkStatus();
  const authenticated = status === 'authenticated' && Boolean(user);
  const userId = authenticated ? (user?.id ?? null) : null;
  const { chats: rawChats, loading, error, connection, reload, startDirect, createGroup } =
    useChats(authenticated);

  const [wantedTab, setActiveTab] = useState<MainTab>('chats');
  const gamesVisible = showsGames(profile?.account_mode);
  const activeTab: MainTab = wantedTab === 'games' && !gamesVisible ? 'chats' : wantedTab;
  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [pendingChatId, setPendingChatId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [readMap, setReadMap] = useState<ReadMap>({});
  const claimBusyRef = useRef(false);

  useEffect(() => {
    setReadMap(userId ? loadReadMap(userId) : {});
  }, [userId]);

  const chats = useMemo(() => applyReadMap(rawChats, readMap), [rawChats, readMap]);
  const selectedChat = chats.find((chat) => chat.id === selectedChatId) ?? null;
  const unreadTotal = chats.reduce(
    (sum, chat) => sum + (chat.muted || chat.archived ? 0 : chat.unread_count),
    0
  );

  // Offenen Chat als gelesen merken, aber nur wenn das Fenster wirklich sichtbar ist.
  const selectedActivity = selectedChat ? lastActivity(selectedChat) : 0;
  useEffect(() => {
    if (!userId || !selectedChatId || !selectedActivity || activeTab !== 'chats') return;
    const mark = () => {
      if (document.visibilityState !== 'visible') return;
      setReadMap((prev) => {
        if ((prev[selectedChatId] ?? 0) >= selectedActivity) return prev;
        const next = { ...prev, [selectedChatId]: selectedActivity };
        saveReadMap(userId, next);
        return next;
      });
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [userId, selectedChatId, selectedActivity, activeTab]);

  useEffect(() => {
    const base = 'StarYak Chat';
    document.title = unreadTotal > 0 ? `(${unreadTotal}) ${base}` : base;
    return () => {
      document.title = base;
    };
  }, [unreadTotal]);

  useEffect(() => {
    if (!userId) return;
    void promptPushAfterLogin();
    return onAppResume(() => {
      void syncPushSubscription();
    });
  }, [userId]);

  // Wer „Gaming“ gewählt hat, startet bei den Spielrunden, außer ein Link öffnet einen Chat.
  const startMode = profile?.account_mode ?? null;
  const startedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!userId || !startMode || startedRef.current === userId) return;
    startedRef.current = userId;
    const opensChat = Boolean(loadPendingClaim()) || new URLSearchParams(window.location.search).has('chat');
    if (startMode === 'gaming_hub' && !opensChat) setActiveTab('games');
  }, [userId, startMode]);

  // Nach Registrierung/Anmeldung den Gast-Raum übernehmen und öffnen.
  useEffect(() => {
    if (!userId || !profile) return;
    if (claimBusyRef.current || !loadPendingClaim()) return;
    claimBusyRef.current = true;
    void (async () => {
      try {
        const conversationId = await claimPendingGuestRoom();
        if (conversationId) setPendingChatId(conversationId);
      } catch {
        clearPendingClaim();
      } finally {
        claimBusyRef.current = false;
        reload();
      }
    })();
  }, [userId, profile, reload]);

  // Push-Benachrichtigungen öffnen den Chat über /?chat=<id>.
  useEffect(() => {
    if (!userId || loading || rawChats.length === 0) return;
    const url = new URL(window.location.href);
    const target = url.searchParams.get('chat');
    if (!target || !rawChats.some((chat) => chat.id === target)) return;
    url.searchParams.delete('chat');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    setPendingChatId(target);
  }, [userId, rawChats, loading]);

  const openChat = useCallback((chatId: string) => {
    setSelectedChatId(chatId);
    setActiveTab('chats');
  }, []);

  /** Für Chats, die gerade erst entstanden sind: neu laden und dann öffnen. */
  const openNewChat = useCallback(
    (chatId: string) => {
      setPendingChatId(chatId);
      reload();
    },
    [reload]
  );

  useEffect(() => {
    if (!pendingChatId || loading || !rawChats.some((chat) => chat.id === pendingChatId)) return;
    openChat(pendingChatId);
    setPendingChatId(null);
  }, [pendingChatId, rawChats, loading, openChat]);

  return {
    status,
    user,
    profile,
    profileLoading,
    authenticated,
    online,
    chats,
    loading,
    error,
    connection,
    reload,
    startDirect,
    createGroup,
    activeTab,
    gamesVisible,
    setActiveTab,
    selectedChatId,
    setSelectedChatId,
    selectedChat,
    openChat,
    openNewChat,
    showCreate,
    setShowCreate,
    unreadTotal,
    needsOnboarding: Boolean(profile && !profile.account_mode),
    displayName: profile?.display_name || user?.email || 'StarYak Nutzer',
  };
}
