import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile as updateFirebaseProfile,
  User,
} from 'firebase/auth';
import { Sparkles, Lock, MessageSquarePlus, Gamepad2 } from 'lucide-react';
import {
  ChatMessage,
  ChatThread,
  DiscordServer,
  FolderName,
  StarYakStore,
  UserProfile,
  WorkspaceMode,
  YakiMessage,
} from './types';
import { INITIAL_STORE } from './data/initialData';
import {
  DEFAULT_DISCORD_SERVERS,
  loadLocalDiscordServers,
  saveLocalDiscordServers,
} from './data/discordDefaults';
import {
  clearStore,
  formatTimeNow,
  formatVoiceDuration,
  loadStore,
  saveStore,
} from './utils/staryakUtils';
import { auth } from './firebase';
import {
  addMessageToFirestore,
  addYakiMessageToFirestore,
  claimUsernameInFirestore,
  clearAllUserDataInFirestore,
  clearYakiMessagesInFirestore,
  createChatInFirestore,
  deleteDiscordServerFromFirestore,
  isValidUsernameFormat,
  loadDiscordServersFromFirestore,
  loadUserStoreFromFirestore,
  normalizeUsername,
  resolveEmailForUsername,
  saveDiscordServerToFirestore,
  saveProfileToFirestore,
  updateChatInFirestore,
  updateMessageInFirestore,
  updateUsernameInFirestore,
} from './services/firestoreSync';
import {
  queueFirebaseTriggerEmail,
  sendFirebasePasswordReset,
  sendFirebaseVerificationEmail,
} from './services/firebaseEmail';
import {
  SUPPORT_CHAT_ID,
  areFreshdeskFunctionsKnownUnavailable,
  fetchFreshdeskChatHistory,
  isFunctionsUnavailableError,
  sendSupportMessageToFreshdesk,
  subscribeToSupportLatestReply,
} from './services/freshdeskFunctions';
import {
  checkMyParentConsentStatus,
  sendParentalConsentLink,
} from './services/parentalClient';
import { LandingOnboarding, RegisterAccountPayload } from './components/LandingOnboarding';
import {
  ParentConsentExternalView,
  PendingParentWaitingView,
} from './components/ParentalVerificationViews';
import { ChatSidebar } from './components/ChatSidebar';
import { ChatView } from './components/ChatView';
import { YakiView } from './components/YakiView';
import { DiscordHubView } from './components/DiscordHubView';
import {
  CallModal,
  GamingOnboardingModal,
  LegalModal,
  LegalTab,
  NewChatModal,
  QRCodeModal,
  SecretVaultModal,
  SettingsModal,
  SupportSecurityModal,
} from './components/AppModals';

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed') {
    return 'E-Mail/Passwort-Anmeldung ist in der Firebase-Konsole noch nicht aktiviert (Authentication → Sign-in method → E-Mail/Passwort aktivieren).';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'E-Mail / @benutzername oder Passwort ist nicht korrekt.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Diese E-Mail-Adresse ist bereits registriert. Bitte melde dich stattdessen an.';
  }
  if (code === 'auth/weak-password') {
    return 'Das Passwort muss mindestens 6 Zeichen lang sein.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Zu viele Versuche. Bitte warte kurz und versuche es erneut.';
  }
  return err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.';
}

export default function App() {
  const [store, setStore] = useState<StarYakStore>(() => loadStore());
  const [discordServers, setDiscordServers] = useState<DiscordServer[]>(() =>
    loadLocalDiscordServers()
  );
  const [discordHubOpen, setDiscordHubOpen] = useState(false);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [yakiOpen, setYakiOpen] = useState(false);

  // Firebase Auth & Cloud Sync state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [awaitingEmailVerification, setAwaitingEmailVerification] = useState(false);

  // Modals
  const [showNewChat, setShowNewChat] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [showVault, setShowVault] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null);
  const [showSupportSecurity, setShowSupportSecurity] = useState(false);
  const [activeCall, setActiveCall] = useState<{
    chatId: string;
    mode: 'audio' | 'video';
  } | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const [showLandingPreview, setShowLandingPreview] = useState(false);
  const [parentOtpToken, setParentOtpToken] = useState<string | null>(null);
  const [parentConsentRoute, setParentConsentRoute] = useState<{ active: boolean; token: string }>(() => {
    if (typeof window === 'undefined') return { active: false, token: '' };
    const path = window.location.pathname;
    const params = new URLSearchParams(window.location.search);
    const tok = params.get('token')?.trim() || '';
    const isRoute = path.includes('/eltern-bestaetigung') || (tok.length >= 32 && !params.has('invite'));
    return { active: isRoute, token: tok };
  });
  const [pendingInvite, setPendingInvite] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const inv = params.get('invite')?.trim();
    return inv || null;
  });

  const channelRef = useRef<BroadcastChannel | null>(null);
  const applyingRemoteRef = useRef(false);
  const skipNextAuthHydrateRef = useRef(false);
  const activeChatIdRef = useRef<string | null>(activeChatId);
  activeChatIdRef.current = activeChatId;
  const storeRef = useRef(store);
  storeRef.current = store;

  const ensureSupportThread = (chats: ChatThread[]): ChatThread[] => {
    if (chats.some((c) => c.id === SUPPORT_CHAT_ID)) {
      return chats;
    }
    const supportThread: ChatThread = {
      id: SUPPORT_CHAT_ID,
      name: 'StarYak Support',
      initials: 'SY',
      avatarColor: '#4F5BD5',
      isGroup: false,
      isChannel: false,
      isStarred: true,
      isMuted: false,
      isArchived: false,
      isLocked: false,
      folder: 'Privat',
      unreadCount: 0,
      lastPreview: 'Direkter Support-Chat',
      lastTime: formatTimeNow(),
      lastTimestamp: Date.now(),
      statusText: 'Live-Support',
      accentColor: 'indigo',
      disappearingTimer: 'off',
      participants: ['Ich', 'StarYak Support'],
      messages: [],
    };
    return [supportThread, ...chats];
  };

  const notify = (text: string) => {
    setToast(text);
    window.setTimeout(() => {
      setToast((prev) => (prev === text ? null : prev));
    }, 3200);
  };

  // Persist active OTP token in sessionStorage per uid across page reloads
  useEffect(() => {
    if (!firebaseUser) {
      setParentOtpToken(null);
      return;
    }
    try {
      const saved = sessionStorage.getItem(`staryak_parent_otp_${firebaseUser.uid}`);
      if (saved) setParentOtpToken(saved);
    } catch {
      // Ignore storage errors
    }
  }, [firebaseUser?.uid]);

  const updateParentOtpToken = (token: string | null) => {
    setParentOtpToken(token);
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      if (token) sessionStorage.setItem(`staryak_parent_otp_${uid}`, token);
      else sessionStorage.removeItem(`staryak_parent_otp_${uid}`);
    } catch {
      // Ignore storage errors
    }
  };

  // Subscribe to Firebase Auth & hydrate from Cloud Firestore
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user) {
        return;
      }

      if (skipNextAuthHydrateRef.current) {
        skipNextAuthHydrateRef.current = false;
        return;
      }

      try {
        const cloudStore = await loadUserStoreFromFirestore(user.uid);
        if (cloudStore) {
          let finalProfile: UserProfile = { ...cloudStore.profile, onboarded: true };

          const isWaitingMinor =
            (finalProfile.ageGroup === '13-15' || finalProfile.ageGroup === 'under_16') &&
            (finalProfile.accountStatus === 'wartet_auf_eltern' ||
              finalProfile.accountStatus === 'locked_pending_parent');

          if (isWaitingMinor) {
            try {
              const idToken = await user.getIdToken();
              const statusRes = await checkMyParentConsentStatus(
                idToken,
                finalProfile.parentConsentToken
              );
              if (statusRes.status === 'approved') {
                finalProfile = {
                  ...finalProfile,
                  accountStatus: 'aktiv',
                  parentVerificationStatus: 'approved',
                  parentEmail: undefined,
                  verifiedAt: statusRes.verifiedAt || Date.now(),
                  termsVersion: statusRes.termsVersion || '2026.1',
                  minorSafetyMode: true,
                  ghostMode: true,
                  gamingMode: false,
                  gamingModeOnboardingDone: true,
                  allowStrangersDM: false,
                };
                await saveProfileToFirestore(user.uid, finalProfile).catch(() => {});
              } else if (statusRes.status === 'rejected' || statusRes.status === 'expired_deleted') {
                await clearAllUserDataInFirestore(user.uid).catch(() => {});
                await deleteUser(user).catch(async () => {
                  await signOut(auth).catch(() => {});
                });
                clearStore();
                setStore(INITIAL_STORE);
                notify('Dein Konto wurde abgelehnt oder ist nach 7 Tagen abgelaufen und wurde gelöscht.');
                return;
              }
            } catch {
              // ignore network errors on consent check
            }
          }

          setStore({
            ...cloudStore,
            profile: finalProfile,
            chats: ensureSupportThread(cloudStore.chats),
          });
        } else {
          const local = storeRef.current;
          if (local.profile.onboarded) {
            await saveProfileToFirestore(user.uid, local.profile);
            for (const chat of local.chats) {
              if (chat.id === SUPPORT_CHAT_ID) continue;
              await createChatInFirestore(user.uid, local.profile, chat);
              for (const msg of chat.messages) {
                await addMessageToFirestore(user.uid, chat, msg);
              }
            }
            for (const ym of local.yakiMessages) {
              await addYakiMessageToFirestore(user.uid, local.profile, ym);
            }
            setStore((prev) => ({
              ...prev,
              chats: ensureSupportThread(prev.chats),
            }));
          } else {
            const fallbackName =
              user.displayName?.trim() ||
              (user.email ? user.email.split('@')[0] : '') ||
              'StarYak Nutzer';
            const initials =
              fallbackName
                .split(' ')
                .map((w) => w[0])
                .join('')
                .toUpperCase()
                .slice(0, 2) || 'SY';
            const starterProfile: UserProfile = {
              ...INITIAL_STORE.profile,
              name: fallbackName,
              contact: user.email || '',
              avatarInitials: initials,
              onboarded: true,
            };
            await saveProfileToFirestore(user.uid, starterProfile);
            setStore({
              profile: starterProfile,
              chats: ensureSupportThread([]),
              yakiMessages: [],
            });
          }
        }
      } catch (err) {
        console.error('Firestore Sync Fehler:', err);
        notify('Cloud-Daten konnten gerade nicht geladen werden.');
      }

      try {
        const cloudDiscord = await loadDiscordServersFromFirestore(user.uid);
        if (cloudDiscord.length > 0) {
          setDiscordServers(cloudDiscord);
        }
      } catch {
        // Fallback to local Discord servers if subcollection doesn't exist yet
      }
    });

    return unsubscribe;
  }, []);

  // Listen live on users/{uid}/support_sync/latest_reply for real-time agent replies
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const unsubscribe = subscribeToSupportLatestReply(
      firebaseUser.uid,
      (reply) => {
        const timeStr = new Date(reply.timestamp || Date.now()).toLocaleTimeString('de-DE', {
          hour: '2-digit',
          minute: '2-digit',
        });
        const incomingMsg: ChatMessage = {
          id: reply.messageId,
          chatId: SUPPORT_CHAT_ID,
          senderId: 'freshdesk-support',
          senderName: reply.agentName || 'StarYak Support',
          isMe: false,
          type: 'text',
          text: reply.text,
          time: timeStr,
          timestamp: reply.timestamp || Date.now(),
          status: 'read',
        };

        let inserted = false;
        setStore((prev) => {
          const chatsWithSupport = ensureSupportThread(prev.chats);
          return {
            ...prev,
            chats: chatsWithSupport.map((c) => {
              if (c.id !== SUPPORT_CHAT_ID) return c;
              if (c.messages.some((m) => m.id === incomingMsg.id)) {
                return c;
              }
              inserted = true;
              const isOpen = activeChatIdRef.current === SUPPORT_CHAT_ID;
              return {
                ...c,
                messages: [...c.messages, incomingMsg],
                lastPreview: incomingMsg.text,
                lastTime: incomingMsg.time,
                lastTimestamp: incomingMsg.timestamp,
                unreadCount: isOpen ? 0 : c.unreadCount + 1,
              };
            }),
          };
        });

        if (inserted && activeChatIdRef.current !== SUPPORT_CHAT_ID) {
          notify(`Neue Antwort vom ${reply.agentName || 'StarYak Support'}`);
        }
      },
      () => {
        // Ignore if support_sync/latest_reply does not exist yet
      }
    );

    return unsubscribe;
  }, [authReady, firebaseUser?.uid]);

  // Load ticket conversation history from Freshdesk via getChatHistory when opening Support Chat
  useEffect(() => {
    if (!authReady || !firebaseUser || activeChatId !== SUPPORT_CHAT_ID) return;
    if (areFreshdeskFunctionsKnownUnavailable()) {
      setStore((prev) => ({
        ...prev,
        chats: ensureSupportThread(prev.chats).map((c) =>
          c.id === SUPPORT_CHAT_ID
            ? { ...c, statusText: 'Support per E-Mail (support@sseasum.eu)' }
            : c
        ),
      }));
      return;
    }
    let cancelled = false;

    const loadHistory = async () => {
      try {
        const { messages } = await fetchFreshdeskChatHistory();
        if (cancelled || messages.length === 0) return;

        setStore((prev) => {
          const chatsWithSupport = ensureSupportThread(prev.chats);
          return {
            ...prev,
            chats: chatsWithSupport.map((c) => {
              if (c.id !== SUPPORT_CHAT_ID) return c;
              const knownIds = new Set(messages.map((m) => m.id));
              const pendingLocal = c.messages.filter(
                (m) => m.isMe && m.status === 'sent' && !knownIds.has(m.id)
              );
              const merged = [...messages, ...pendingLocal].sort(
                (a, b) => a.timestamp - b.timestamp
              );
              const last = merged[merged.length - 1];
              return {
                ...c,
                messages: merged,
                lastPreview: last?.text || c.lastPreview,
                lastTime: last?.time || c.lastTime,
                lastTimestamp: last?.timestamp || c.lastTimestamp,
                unreadCount: 0,
              };
            }),
          };
        });
      } catch (err) {
        if (!cancelled) {
          if (isFunctionsUnavailableError(err)) {
            setStore((prev) => ({
              ...prev,
              chats: ensureSupportThread(prev.chats).map((c) =>
                c.id === SUPPORT_CHAT_ID
                  ? { ...c, statusText: 'Support per E-Mail (support@sseasum.eu)' }
                  : c
              ),
            }));
          } else {
            notify(
              err instanceof Error
                ? err.message
                : 'Support-Verlauf konnte nicht geladen werden.'
            );
          }
        }
      }
    };

    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser?.uid, activeChatId]);

  // Multi-tab real-time sync via BroadcastChannel + storage event
  useEffect(() => {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('staryak_sync');
      channelRef.current = ch;
      ch.onmessage = (ev: MessageEvent<{ type?: string; store?: StarYakStore }>) => {
        if (ev.data?.type === 'SYNC_STORE' && ev.data.store) {
          applyingRemoteRef.current = true;
          setStore(ev.data.store);
        }
      };
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'staryak_chat_store_v2' && e.newValue) {
        try {
          const next = JSON.parse(e.newValue) as StarYakStore;
          if (next && Array.isArray(next.chats) && next.profile) {
            applyingRemoteRef.current = true;
            setStore(next);
          }
        } catch {
          // Ignore malformed storage payload
        }
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      channelRef.current?.close();
      channelRef.current = null;
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    saveStore(store);
    if (applyingRemoteRef.current) {
      applyingRemoteRef.current = false;
      return;
    }
    channelRef.current?.postMessage({ type: 'SYNC_STORE', store });
  }, [store]);

  useEffect(() => {
    saveLocalDiscordServers(discordServers);
  }, [discordServers]);

  const handleUpdateDiscordServers = (
    updater: (prev: DiscordServer[]) => DiscordServer[]
  ) => {
    const prevList = discordServers;
    const nextList = updater(prevList);
    setDiscordServers(nextList);

    if (authReady && firebaseUser) {
      const nextIds = new Set(nextList.map((s) => s.id));
      for (const oldSrv of prevList) {
        if (!nextIds.has(oldSrv.id)) {
          void deleteDiscordServerFromFirestore(firebaseUser.uid, oldSrv.id).catch(
            () => {}
          );
        }
      }
      for (const nextSrv of nextList) {
        const prevSrv = prevList.find((s) => s.id === nextSrv.id);
        if (!prevSrv || prevSrv !== nextSrv) {
          void saveDiscordServerToFirestore(
            firebaseUser.uid,
            storeRef.current.profile,
            nextSrv
          ).catch(() => {});
        }
      }
    }
  };

  const handlePasswordLogin = async (
    identifier: string,
    password: string
  ): Promise<string | null> => {
    setAuthLoading(true);
    try {
      const trimmed = identifier.trim();
      const looksLikeEmail = !trimmed.startsWith('@') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);

      let loginEmail = trimmed.toLowerCase();
      if (!looksLikeEmail) {
        const cleanHandle = normalizeUsername(trimmed);
        if (!isValidUsernameFormat(cleanHandle)) {
          return 'Bitte gib eine gültige E-Mail-Adresse oder einen @benutzernamen ein.';
        }
        const resolved = await resolveEmailForUsername(cleanHandle);
        if (!resolved) {
          return `Kein Konto mit @${cleanHandle} gefunden.`;
        }
        loginEmail = resolved;
      }

      const cred = await signInWithEmailAndPassword(auth, loginEmail, password);
      const cloudStore = await loadUserStoreFromFirestore(cred.user.uid);
      if (cloudStore) {
        let hydratedProfile: UserProfile = {
          ...cloudStore.profile,
          onboarded: true,
        };
        const isWaitingMinor =
          (hydratedProfile.ageGroup === '13-15' || hydratedProfile.ageGroup === 'under_16') &&
          (hydratedProfile.accountStatus === 'wartet_auf_eltern' ||
            hydratedProfile.accountStatus === 'locked_pending_parent');
        if (isWaitingMinor) {
          try {
            const idToken = await cred.user.getIdToken();
            const statusRes = await checkMyParentConsentStatus(
              idToken,
              hydratedProfile.parentConsentToken
            );
            if (statusRes.status === 'approved') {
              hydratedProfile = {
                ...hydratedProfile,
                accountStatus: 'aktiv',
                parentVerificationStatus: 'approved',
                parentEmail: undefined,
                verifiedAt: statusRes.verifiedAt || Date.now(),
                termsVersion: statusRes.termsVersion || '2026.1',
                minorSafetyMode: true,
                ghostMode: true,
                gamingMode: false,
                gamingModeOnboardingDone: true,
                allowStrangersDM: false,
              };
              await saveProfileToFirestore(cred.user.uid, hydratedProfile).catch(() => {});
            } else if (statusRes.status === 'rejected' || statusRes.status === 'expired_deleted') {
              await clearAllUserDataInFirestore(cred.user.uid).catch(() => {});
              await deleteUser(cred.user).catch(async () => {
                await signOut(auth).catch(() => {});
              });
              clearStore();
              setStore(INITIAL_STORE);
              return 'Dieses Konto wurde von den Eltern abgelehnt oder ist nach 7 Tagen abgelaufen und wurde gelöscht.';
            }
          } catch {
            // ignore consent check error
          }
        }
        setStore({
          ...cloudStore,
          chats: ensureSupportThread(cloudStore.chats),
          profile: hydratedProfile,
        });
      }
      notify(`Willkommen zurück${cloudStore?.profile.name ? `, ${cloudStore.profile.name}` : ''}!`);
      return null;
    } catch (err) {
      return mapFirebaseAuthError(err);
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordRegister = async (
    payload: RegisterAccountPayload
  ): Promise<{
    error: string | null;
    verificationSent: boolean;
    parentInviteSent?: boolean;
    parentInviteError?: string;
  }> => {
    setAuthLoading(true);
    skipNextAuthHydrateRef.current = true;
    let createdUser: User | null = null;
    try {
      const cred = await createUserWithEmailAndPassword(auth, payload.email, payload.password);
      createdUser = cred.user;
      await updateFirebaseProfile(cred.user, { displayName: payload.name }).catch(() => {});

      const initials = payload.name
        .split(' ')
        .map((p) => p[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);

      const isMinor = payload.ageGroup === '13-15' || payload.ageGroup === 'under_16';
      const cleanHandle = normalizeUsername(payload.username);

      const newProfile: UserProfile = {
        ...storeRef.current.profile,
        name: payload.name,
        username: cleanHandle,
        contact: payload.email,
        avatarInitials: initials || 'SY',
        avatarColor: payload.avatarColor,
        avatarEmoji: payload.avatarEmoji,
        secretPin: payload.secretPin,
        ageConfirmed16: payload.ageConfirmed16,
        ageGroup: payload.ageGroup,
        parentEmail: isMinor ? payload.parentEmail : undefined,
        parentVerificationStatus: isMinor ? 'wartet_auf_eltern' : 'not_required',
        accountStatus: isMinor ? 'wartet_auf_eltern' : 'aktiv',
        minorSafetyMode: isMinor,
        ghostMode: isMinor ? true : storeRef.current.profile.ghostMode,
        gamingMode: false,
        gamingModeOnboardingDone: isMinor ? true : false,
        allowStrangersDM: !isMinor,
        termsVersion: '2026.1',
        verifiedAt: isMinor ? 0 : Date.now(),
        onboarded: true,
      };

      await saveProfileToFirestore(cred.user.uid, newProfile);
      await claimUsernameInFirestore(cred.user.uid, payload.username, payload.email);
      createdUser = null;

      let verificationSent = false;
      try {
        await sendFirebaseVerificationEmail();
        verificationSent = true;
      } catch {
        verificationSent = false;
      }

      let parentInviteSent = false;
      let parentInviteError: string | undefined;
      if (isMinor && payload.parentEmail) {
        try {
          const idToken = await cred.user.getIdToken();
          const linkRes = await sendParentalConsentLink(idToken, {
            childUsername: cleanHandle,
            childName: payload.name,
            parentEmail: payload.parentEmail,
          });
          parentInviteSent = Boolean(linkRes.sent && linkRes.delivered !== false);
          parentInviteError = linkRes.deliveryHint || linkRes.error;
          if (linkRes.token) {
            newProfile.parentConsentToken = linkRes.token;
            newProfile.parentTokenExpiresAt = linkRes.expiresAt;
            await saveProfileToFirestore(cred.user.uid, newProfile).catch(() => {});
          }
        } catch (inviteErr) {
          parentInviteError =
            inviteErr instanceof Error
              ? inviteErr.message
              : 'Bestätigungslink an Eltern konnte nicht gesendet werden.';
        }
      }

      setStore({
        profile: { ...newProfile, onboarded: false },
        chats: ensureSupportThread([]),
        yakiMessages: [],
      });
      setAwaitingEmailVerification(true);
      return {
        error: null,
        verificationSent,
        parentInviteSent,
        parentInviteError,
      };
    } catch (err) {
      skipNextAuthHydrateRef.current = false;
      if (createdUser) {
        await createdUser.delete().catch(() => {});
      }
      return { error: mapFirebaseAuthError(err), verificationSent: false };
    } finally {
      setAuthLoading(false);
    }
  };

  const handleCompleteOnboarding = (verified = false) => {
    setAwaitingEmailVerification(false);
    setShowLandingPreview(false);
    setStore((prev) => ({
      ...prev,
      profile: { ...prev.profile, onboarded: true },
    }));
    const p = storeRef.current.profile;
    const isMinorPending =
      (p.ageGroup === '13-15' || p.ageGroup === 'under_16') &&
      p.accountStatus !== 'active' &&
      p.accountStatus !== 'aktiv' &&
      p.parentVerificationStatus !== 'approved';
    if (isMinorPending) {
      notify(
        verified
          ? 'E-Mail bestätigt! Wir warten nun auf die Bestätigung deiner Eltern.'
          : 'Wir warten auf die Bestätigung deiner Eltern.'
      );
      return;
    }
    notify(
      verified
        ? `E-Mail bestätigt! Willkommen bei StarYak, @${p.username}!`
        : `Willkommen bei StarYak, @${p.username}!`
    );
  };

  const handlePasswordReset = async (identifier: string): Promise<{ email?: string; error?: string }> => {
    try {
      const targetEmail = await sendFirebasePasswordReset(identifier);
      return { email: targetEmail };
    } catch (err) {
      return { error: mapFirebaseAuthError(err) };
    }
  };

  const handleSignOut = async () => {
    updateParentOtpToken(null);
    await signOut(auth);
    clearStore();
    setAwaitingEmailVerification(false);
    setShowLandingPreview(false);
    setStore(INITIAL_STORE);
    setDiscordServers(DEFAULT_DISCORD_SERVERS);
    setDiscordHubOpen(false);
    setActiveChatId(null);
    setYakiOpen(false);
    setShowSettings(false);
    notify('Erfolgreich abgemeldet.');
  };

  const handleDeletePendingAccount = async () => {
    const currentUser = auth.currentUser;
    updateParentOtpToken(null);
    if (currentUser) {
      await clearAllUserDataInFirestore(currentUser.uid).catch(() => {});
      await deleteUser(currentUser).catch(async () => {
        await signOut(auth).catch(() => {});
      });
    }
    clearStore();
    setAwaitingEmailVerification(false);
    setShowLandingPreview(false);
    setStore(INITIAL_STORE);
    setDiscordServers(DEFAULT_DISCORD_SERVERS);
    setDiscordHubOpen(false);
    setActiveChatId(null);
    setYakiOpen(false);
    setShowSettings(false);
    notify('Dein Konto und alle gespeicherten Daten wurden gelöscht.');
  };

  // Handle ?invite=Name links once onboarded
  useEffect(() => {
    if (!store.profile.onboarded || !pendingInvite) return;
    const cleanName = pendingInvite.trim();
    setPendingInvite(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.toString());
    }
    if (!cleanName) return;

    const existing = store.chats.find(
      (c) => c.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (existing) {
      setYakiOpen(false);
      setActiveChatId(existing.id);
      return;
    }

    const colors = ['#4F5BD5', '#3E476E', '#5C3B4D', '#2E564F', '#4C3F6E', '#364A63'];
    const color = colors[cleanName.length % colors.length];
    const initials = cleanName
      .replace(/^@/, '')
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);

    const invitedChat: ChatThread = {
      id: `chat-${Date.now()}`,
      name: cleanName,
      initials: initials || 'SY',
      avatarColor: color,
      isGroup: false,
      isChannel: false,
      isStarred: false,
      isMuted: false,
      isArchived: false,
      isLocked: false,
      folder: 'Privat',
      unreadCount: 0,
      lastPreview: 'Über Einladungslink verbunden',
      lastTime: formatTimeNow(),
      lastTimestamp: Date.now(),
      statusText: 'Online',
      accentColor: 'indigo',
      disappearingTimer: 'off',
      participants: ['Ich', cleanName],
      messages: [],
    };
    setStore((prev) => ({ ...prev, chats: [invitedChat, ...prev.chats] }));
    if (authReady && firebaseUser) {
      createChatInFirestore(firebaseUser.uid, store.profile, invitedChat).catch(() => {});
    }
    setYakiOpen(false);
    setActiveChatId(invitedChat.id);
    notify(`Mit „${cleanName}“ über Einladungslink verbunden.`);
  }, [store.profile.onboarded, pendingInvite, store.chats, authReady, firebaseUser, store.profile]);

  // On desktop viewports, pre-select first unlocked chat when entering app
  useEffect(() => {
    if (
      store.profile.onboarded &&
      !activeChatId &&
      !yakiOpen &&
      typeof window !== 'undefined' &&
      window.innerWidth >= 768
    ) {
      const first = store.chats.find((c) => !c.isLocked && !c.isArchived);
      if (first) setActiveChatId(first.id);
    }
  }, [store.profile.onboarded, activeChatId, yakiOpen, store.chats]);

  const activeChat = useMemo(
    () => store.chats.find((c) => c.id === activeChatId) || null,
    [store.chats, activeChatId]
  );

  const callChat = useMemo(
    () => (activeCall ? store.chats.find((c) => c.id === activeCall.chatId) || null : null),
    [store.chats, activeCall]
  );

  const updateProfile = async (updates: Partial<UserProfile>): Promise<void> => {
    const previousProfile = storeRef.current.profile;
    const oldUsername = previousProfile.username;
    const nextProfile: UserProfile = {
      ...previousProfile,
      ...updates,
    };
    setStore((prev) => ({
      ...prev,
      profile: { ...prev.profile, ...updates },
    }));
    if (authReady && firebaseUser) {
      try {
        if (
          updates.username &&
          normalizeUsername(updates.username) !== normalizeUsername(oldUsername)
        ) {
          await updateUsernameInFirestore(
            firebaseUser.uid,
            oldUsername,
            updates.username,
            nextProfile.contact || firebaseUser.email || ''
          );
        }
        await saveProfileToFirestore(firebaseUser.uid, nextProfile);
      } catch (err) {
        setStore((prev) => ({
          ...prev,
          profile: previousProfile,
        }));
        const msg = err instanceof Error ? err.message : 'Profil-Speicherung fehlgeschlagen.';
        notify(msg);
        throw err instanceof Error ? err : new Error(msg);
      }
    }
  };

  const updateChat = (chatId: string, updater: (c: ChatThread) => ChatThread) => {
    const target = storeRef.current.chats.find((c) => c.id === chatId);
    const updatedChat = target ? updater(target) : null;
    setStore((prev) => ({
      ...prev,
      chats: prev.chats.map((c) => (c.id === chatId ? updater(c) : c)),
    }));
    if (updatedChat && chatId !== SUPPORT_CHAT_ID && authReady && firebaseUser) {
      updateChatInFirestore(firebaseUser.uid, updatedChat).catch(() => {});
    }
  };

  const handleSelectChat = (chatId: string) => {
    setYakiOpen(false);
    setActiveChatId(chatId);
    updateChat(chatId, (c) => ({ ...c, unreadCount: 0 }));
  };

  const handleSendMessage = (chatId: string, msg: ChatMessage) => {
    const target = storeRef.current.chats.find((c) => c.id === chatId);
    const updatedChat: ChatThread | null = target
      ? {
          ...target,
          messages: [...target.messages, msg],
          lastPreview: msg.text,
          lastTime: msg.time,
          lastTimestamp: msg.timestamp,
          unreadCount: 0,
        }
      : null;

    setStore((prev) => ({
      ...prev,
      chats: prev.chats.map((c) =>
        c.id === chatId
          ? {
              ...c,
              messages: [...c.messages, msg],
              lastPreview: msg.text,
              lastTime: msg.time,
              lastTimestamp: msg.timestamp,
              unreadCount: 0,
            }
          : c
      ),
    }));

    if (chatId === SUPPORT_CHAT_ID) {
      if (!authReady || !firebaseUser) {
        notify('Bitte melde dich an, um dem Support zu schreiben.');
        return;
      }
      const sendSupportViaEmailFallback = () => {
        const p = storeRef.current.profile;
        return queueFirebaseTriggerEmail({
          toEmail: 'support@sseasum.eu',
          subject: `[StarYak Support]${p.username ? ` @${p.username}` : ''}`,
          bodyText: msg.text,
          senderName: p.name || p.username || 'StarYak Nutzer',
          replyTo: p.contact || firebaseUser.email || undefined,
        })
          .then(() => {
            setStore((prev) => ({
              ...prev,
              chats: prev.chats.map((c) =>
                c.id === SUPPORT_CHAT_ID
                  ? {
                      ...c,
                      statusText: 'Support per E-Mail (support@sseasum.eu)',
                      messages: c.messages.map((m) =>
                        m.id === msg.id ? { ...m, status: 'delivered' } : m
                      ),
                    }
                  : c
              ),
            }));
          })
          .catch(() => {
            notify('Support-Nachricht konnte gerade nicht übermittelt werden.');
          });
      };

      if (areFreshdeskFunctionsKnownUnavailable()) {
        void sendSupportViaEmailFallback();
        return;
      }

      sendSupportMessageToFreshdesk(msg.text)
        .then((res) => {
          setStore((prev) => ({
            ...prev,
            chats: prev.chats.map((c) =>
              c.id === SUPPORT_CHAT_ID
                ? {
                    ...c,
                    statusText: `Ticket #${res.ticketId} · Verbunden`,
                    messages: c.messages.map((m) =>
                      m.id === msg.id ? { ...m, status: 'delivered' } : m
                    ),
                  }
                : c
            ),
          }));
        })
        .catch((err) => {
          if (isFunctionsUnavailableError(err)) {
            void sendSupportViaEmailFallback();
            return;
          }
          notify(
            err instanceof Error
              ? err.message
              : 'Nachricht konnte nicht an Freshdesk gesendet werden.'
          );
        });
      return;
    }

    if (updatedChat && authReady && firebaseUser) {
      addMessageToFirestore(firebaseUser.uid, updatedChat, msg).catch(() => {
        notify('Nachricht konnte nicht in Firestore gespeichert werden.');
      });
    }
  };

  const handleUpdateMessage = (
    chatId: string,
    msgId: string,
    updater: (m: ChatMessage) => ChatMessage
  ) => {
    const targetChat = storeRef.current.chats.find((c) => c.id === chatId);
    const targetMsg = targetChat?.messages.find((m) => m.id === msgId);
    const updatedMsg = targetMsg ? updater(targetMsg) : null;

    setStore((prev) => ({
      ...prev,
      chats: prev.chats.map((c) =>
        c.id === chatId
          ? { ...c, messages: c.messages.map((m) => (m.id === msgId ? updater(m) : m)) }
          : c
      ),
    }));

    if (updatedMsg && chatId !== SUPPORT_CHAT_ID && authReady && firebaseUser) {
      updateMessageInFirestore(firebaseUser.uid, chatId, updatedMsg).catch(() => {});
    }
  };

  const handleCreateChat = (params: {
    name: string;
    isGroup: boolean;
    isChannel: boolean;
    folder: FolderName;
    participants: string[];
  }) => {
    const colors = ['#4F5BD5', '#3E476E', '#5C3B4D', '#2E564F', '#4C3F6E', '#364A63'];
    const color = colors[Math.floor(Math.random() * colors.length)];
    const initials = params.name
      .replace(/^@/, '')
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);

    const newChat: ChatThread = {
      id: `chat-${Date.now()}`,
      name: params.name,
      initials: initials || 'SY',
      avatarColor: color,
      isGroup: params.isGroup,
      isChannel: params.isChannel,
      isStarred: false,
      isMuted: false,
      isArchived: false,
      isLocked: false,
      folder: params.folder,
      unreadCount: 0,
      lastPreview: 'Chat gestartet',
      lastTime: formatTimeNow(),
      lastTimestamp: Date.now(),
      statusText: params.isGroup
        ? params.participants.join(', ')
        : params.isChannel
        ? 'Kanal · 1 Abonnent'
        : 'Online',
      accentColor: 'indigo',
      disappearingTimer: 'off',
      participants: params.participants,
      messages: [],
    };

    setStore((prev) => ({
      ...prev,
      chats: [newChat, ...prev.chats],
    }));
    if (authReady && firebaseUser) {
      createChatInFirestore(firebaseUser.uid, storeRef.current.profile, newChat).catch(() => {
        notify('Chat konnte nicht in Firestore gespeichert werden.');
      });
    }
    setYakiOpen(false);
    setActiveChatId(newChat.id);
    notify(`„${params.name}“ erstellt.`);
  };

  if (parentConsentRoute.active) {
    return (
      <ParentConsentExternalView
        token={parentConsentRoute.token}
        onNavigateHome={() => {
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
          }
          setParentConsentRoute({ active: false, token: '' });
        }}
      />
    );
  }

  if (!store.profile.onboarded || awaitingEmailVerification || showLandingPreview) {
    return (
      <LandingOnboarding
        profile={store.profile}
        authLoading={authLoading}
        awaitingEmailVerification={awaitingEmailVerification}
        onPasswordLogin={handlePasswordLogin}
        onPasswordRegister={handlePasswordRegister}
        onCompleteRegistration={handleCompleteOnboarding}
        onPasswordReset={handlePasswordReset}
        onResendParentInvite={async (parentEmail) => {
          const user = auth.currentUser;
          if (!user) {
            return { sent: false, error: 'Bitte melde dich erneut an.' };
          }
          const idToken = await user.getIdToken();
          const linkRes = await sendParentalConsentLink(idToken, {
            childUsername: storeRef.current.profile.username || storeRef.current.profile.name,
            childName: storeRef.current.profile.name || storeRef.current.profile.username,
            parentEmail,
          });
          if (linkRes.token) {
            await updateProfile({
              parentEmail,
              parentConsentToken: linkRes.token,
              parentTokenExpiresAt: linkRes.expiresAt,
            }).catch(() => {});
          }
          return {
            sent: Boolean(linkRes.sent && linkRes.delivered !== false),
            error: linkRes.deliveryHint || linkRes.error,
          };
        }}
        onReturnToChat={
          store.profile.onboarded && !awaitingEmailVerification
            ? () => setShowLandingPreview(false)
            : undefined
        }
      />
    );
  }

  const isMinorAccount =
    store.profile.ageGroup === '13-15' || store.profile.ageGroup === 'under_16';
  const isLockedMinor =
    isMinorAccount &&
    store.profile.accountStatus !== 'active' &&
    store.profile.accountStatus !== 'aktiv' &&
    store.profile.parentVerificationStatus !== 'approved';

  if (isLockedMinor) {
    return (
      <PendingParentWaitingView
        profile={store.profile}
        otpToken={parentOtpToken}
        getIdToken={() =>
          auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve(null)
        }
        onParentApproved={() => {
          void updateProfile({
            parentVerificationStatus: 'approved',
            accountStatus: 'aktiv',
            parentEmail: '',
            minorSafetyMode: true,
            ghostMode: true,
            gamingMode: false,
            gamingModeOnboardingDone: true,
            allowStrangersDM: false,
            termsVersion: '2026.1',
            verifiedAt: Date.now(),
          }).catch(() => {});
          notify('Eltern-Bestätigung erfolgreich! Dein Chat-Zugang ist jetzt freigeschaltet.');
        }}
        onUpdateParentEmail={async (newEmail, tokenInfo) => {
          await updateProfile({
            parentEmail: newEmail,
            ...(tokenInfo?.token ? { parentConsentToken: tokenInfo.token } : {}),
            ...(tokenInfo?.expiresAt ? { parentTokenExpiresAt: tokenInfo.expiresAt } : {}),
          });
        }}
        onDeleteAccount={handleDeletePendingAccount}
        onSignOut={handleSignOut}
      />
    );
  }

  const openDiscordHub = () => {
    if (isMinorAccount) {
      notify('Der Discord & Gaming-Hub steht erst ab 16 Jahren zur Verfügung.');
      return;
    }
    if (!store.profile.gamingMode) {
      notify('Der Discord & Hub ist nur im Gaming-Plan verfügbar. Bitte aktiviere den Gaming-Modus in den Einstellungen.');
      return;
    }
    setDiscordHubOpen(true);
  };

  if (discordHubOpen && !isMinorAccount) {
    return (
      <>
        <DiscordHubView
          profile={store.profile}
          servers={discordServers}
          onUpdateServers={handleUpdateDiscordServers}
          onBackToChats={() => setDiscordHubOpen(false)}
          onNotify={notify}
        />
        {toast && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[#131726] border border-[#8B9BFF]/40 text-xs sm:text-sm text-white shadow-2xl pointer-events-none">
            {toast}
          </div>
        )}
      </>
    );
  }

  const showSidebarOnMobile = !activeChatId && !yakiOpen;
  const showDetailOnMobile = Boolean(activeChatId || yakiOpen);

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#0B0E17] text-slate-100 flex relative">
      {/* Left Column: Chat List */}
      <div
        className={`${
          showSidebarOnMobile ? 'flex' : 'hidden md:flex'
        } w-full md:w-auto h-full`}
      >
        <ChatSidebar
          profile={store.profile}
          chats={store.chats}
          activeChatId={activeChatId}
          yakiOpen={yakiOpen}
          onSelectChat={handleSelectChat}
          onOpenYaki={() => {
            setYakiOpen(true);
            setActiveChatId(null);
          }}
          onOpenDiscordHub={openDiscordHub}
          onOpenNewChat={() => setShowNewChat(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenQR={() => setShowQR(true)}
          onOpenSecretVault={() => setShowVault(true)}
          onOpenSupportSecurity={() => setShowSupportSecurity(true)}
          onOpenLegal={(tab) => setLegalTab(tab)}
          onBackToLanding={() => setShowLandingPreview(true)}
          onToggleWorkspace={(mode: WorkspaceMode) => {
            void updateProfile({ workspace: mode }).catch(() => {});
            notify(`Profil gewechselt zu: ${mode}`);
          }}
          onToggleGhostMode={() => {
            const next = !store.profile.ghostMode;
            void updateProfile({ ghostMode: next }).catch(() => {});
            notify(
              next
                ? 'Ghost-Modus aktiviert: Lesebestätigung & Status pausiert.'
                : 'Ghost-Modus deaktiviert.'
            );
          }}
          onToggleStar={(id) => {
            const target = store.chats.find((c) => c.id === id);
            updateChat(id, (c) => ({ ...c, isStarred: !c.isStarred }));
            notify(
              target?.isStarred
                ? 'Stern entfernt.'
                : `„${target?.name}“ als Stern-Chat oben angepinnt.`
            );
          }}
          onToggleMute={(id) => {
            const target = store.chats.find((c) => c.id === id);
            updateChat(id, (c) => ({ ...c, isMuted: !c.isMuted }));
            notify(
              target?.isMuted ? 'Benachrichtigungen aktiviert.' : 'Chat stummgeschaltet.'
            );
          }}
          onToggleArchive={(id) => {
            const target = store.chats.find((c) => c.id === id);
            updateChat(id, (c) => ({ ...c, isArchived: !c.isArchived }));
            if (activeChatId === id) setActiveChatId(null);
            notify(
              target?.isArchived ? 'Aus dem Archiv geholt.' : 'Chat archiviert.'
            );
          }}
          onMoveFolder={(id, folder) => {
            updateChat(id, (c) => ({ ...c, folder }));
            notify(`In Ordner „${folder}“ verschoben.`);
          }}
          onLockChat={(id) => {
            updateChat(id, (c) => ({ ...c, isLocked: true }));
            if (activeChatId === id) setActiveChatId(null);
            notify('Chat in Geheim-Chat-Ordner (PIN) gesperrt.');
          }}
        />
      </div>

      {/* Right Column: Active Chat, Yaki AI, or Desktop Welcome Empty State */}
      <main
        className={`${
          showDetailOnMobile ? 'flex' : 'hidden md:flex'
        } flex-1 h-full min-w-0 starry-canvas`}
      >
        {yakiOpen ? (
          <YakiView
            messages={store.yakiMessages}
            onBack={() => setYakiOpen(false)}
            onAddMessage={(msg: YakiMessage) => {
              setStore((prev) => ({
                ...prev,
                yakiMessages: [...prev.yakiMessages, msg],
              }));
              if (authReady && firebaseUser) {
                addYakiMessageToFirestore(firebaseUser.uid, storeRef.current.profile, msg).catch(
                  () => {}
                );
              }
            }}
            onClearHistory={() => {
              setStore((prev) => ({ ...prev, yakiMessages: [] }));
              if (authReady && firebaseUser) {
                clearYakiMessagesInFirestore(firebaseUser.uid).catch(() => {});
              }
            }}
          />
        ) : activeChat ? (
          <ChatView
            chat={activeChat}
            profile={store.profile}
            onBack={() => setActiveChatId(null)}
            onSendMessage={handleSendMessage}
            onUpdateMessage={handleUpdateMessage}
            onUpdateChat={updateChat}
            onToggleGhostMode={() => {
              const next = !store.profile.ghostMode;
              void updateProfile({ ghostMode: next }).catch(() => {});
              notify(
                next ? 'Ghost-Modus aktiviert.' : 'Ghost-Modus deaktiviert.'
              );
            }}
            onStartCall={(mode) =>
              setActiveCall({ chatId: activeChat.id, mode })
            }
            onNotify={notify}
          />
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <img
              src="/staryak-logo.png"
              alt="StarYak"
              className="w-24 h-24 object-contain mb-5 opacity-95"
            />
            <h2 className="font-display text-2xl font-bold text-white mb-2">
              Star<span className="text-[#8B9BFF]">Yak</span> Chat
            </h2>
            <p className="text-sm text-slate-400 max-w-sm mb-6">
              Wähle links eine Unterhaltung aus, starte einen neuen Chat oder frag deinen KI-Assistenten Yaki.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setYakiOpen(true)}
                className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#6366F1] to-[#A855F7] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-[#FBBF24]" />
                <span>Yaki fragen</span>
              </button>
              <button
                type="button"
                onClick={() => setShowNewChat(true)}
                className="px-5 py-2.5 rounded-full bg-[#131726] border border-white/12 text-slate-200 text-sm font-medium inline-flex items-center gap-2 cursor-pointer hover:border-white/25"
              >
                <MessageSquarePlus className="w-4 h-4 text-[#8B9BFF]" />
                <span>Neuer Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setShowVault(true)}
                className="px-5 py-2.5 rounded-full bg-[#131726] border border-white/12 text-slate-200 text-sm font-medium inline-flex items-center gap-2 cursor-pointer hover:border-[#FBBF24]/50"
              >
                <Lock className="w-4 h-4 text-[#FBBF24]" />
                <span>Geheim-Chats</span>
              </button>
              {!isMinorAccount && store.profile.gamingMode && (
                <button
                  type="button"
                  onClick={openDiscordHub}
                  className="px-5 py-2.5 rounded-full bg-[#5865F2] hover:bg-[#4752C4] text-white text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                >
                  <Gamepad2 className="w-4 h-4" />
                  <span>Discord &amp; Server-Hub</span>
                </button>
              )}
            </div>
            <footer className="mt-10 text-xs text-slate-500 flex flex-wrap items-center justify-center gap-2">
              <span>StarYak Studios Entwicklungen</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalTab('impressum')}
                className="text-slate-400 hover:text-[#8B9BFF] hover:underline cursor-pointer"
              >
                Impressum
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalTab('datenschutz')}
                className="text-slate-400 hover:text-[#8B9BFF] hover:underline cursor-pointer"
              >
                Datenschutz
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setLegalTab('agb')}
                className="text-slate-400 hover:text-[#8B9BFF] hover:underline cursor-pointer"
              >
                AGB
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setShowSupportSecurity(true)}
                className="text-slate-400 hover:text-[#8B9BFF] hover:underline cursor-pointer"
              >
                Support &amp; Sicherheit
              </button>
            </footer>
          </div>
        )}
      </main>

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[#131726] border border-[#8B9BFF]/40 text-xs sm:text-sm text-white shadow-2xl pointer-events-none">
          {toast}
        </div>
      )}

      {/* Modals */}
      {showNewChat && (
        <NewChatModal
          onClose={() => setShowNewChat(false)}
          onCreateChat={handleCreateChat}
        />
      )}

      {showQR && (
        <QRCodeModal
          profile={store.profile}
          onClose={() => setShowQR(false)}
        />
      )}

      {showVault && (
        <SecretVaultModal
          chats={store.chats}
          correctPin={store.profile.secretPin}
          onClose={() => setShowVault(false)}
          onOpenLockedChat={(id) => {
            setYakiOpen(false);
            setActiveChatId(id);
          }}
          onUnlockChat={(id) => {
            updateChat(id, (c) => ({ ...c, isLocked: false }));
            notify('Chat aus dem Geheim-Ordner entsperrt.');
          }}
        />
      )}

      {showSettings && (
        <SettingsModal
          store={store}
          cloudUser={
            firebaseUser
              ? {
                  uid: firebaseUser.uid,
                  email: firebaseUser.email,
                  displayName: firebaseUser.displayName,
                }
              : null
          }
          onSignOut={handleSignOut}
          onClose={() => setShowSettings(false)}
          onUpdateProfile={async (updates) => {
            await updateProfile(updates);
            notify('Einstellungen aktualisiert.');
          }}
          onRestoreStore={async (restored) => {
            const hydrated = {
              ...restored,
              profile: { ...restored.profile, onboarded: true },
            };
            setStore(hydrated);
            setActiveChatId(hydrated.chats.find((c) => !c.isLocked)?.id || null);
            if (authReady && firebaseUser) {
              try {
                await saveProfileToFirestore(firebaseUser.uid, hydrated.profile);
                for (const chat of hydrated.chats) {
                  if (chat.id === SUPPORT_CHAT_ID) continue;
                  await createChatInFirestore(firebaseUser.uid, hydrated.profile, chat);
                  for (const msg of chat.messages) {
                    await addMessageToFirestore(firebaseUser.uid, chat, msg);
                  }
                }
              } catch {
                notify('Backup lokal geladen, Cloud-Upload unvollständig.');
              }
            }
          }}
          onResetData={async () => {
            updateParentOtpToken(null);
            clearStore();
            if (authReady && firebaseUser) {
              await clearAllUserDataInFirestore(firebaseUser.uid).catch(() => {});
              await signOut(auth).catch(() => {});
            }
            setAwaitingEmailVerification(false);
            setShowLandingPreview(false);
            setStore(INITIAL_STORE);
            setActiveChatId(null);
            setYakiOpen(false);
            setShowSettings(false);
            notify('Alle App-Daten wurden zurückgesetzt.');
          }}
        />
      )}

      {activeCall && callChat && (
        <CallModal
          chat={callChat}
          initialMode={activeCall.mode}
          onClose={() => setActiveCall(null)}
          onLeaveAudioMessage={({ durationSec, audioUrl, transcript, waveform }) => {
            handleSendMessage(callChat.id, {
              id: `msg-call-${Date.now()}`,
              chatId: callChat.id,
              senderId: 'me',
              senderName: store.profile.name || 'Ich',
              isMe: true,
              type: 'voice',
              text: `Audio-Nachricht nach Anruf (${formatVoiceDuration(durationSec)})`,
              time: formatTimeNow(),
              timestamp: Date.now(),
              status: store.profile.ghostMode ? 'sent' : 'delivered',
              voice: {
                durationSec,
                audioUrl,
                transcript,
                waveform,
              },
            });
            notify('Audio-Nachricht im Chat hinterlassen.');
          }}
        />
      )}

      {legalTab && (
        <LegalModal initialTab={legalTab} onClose={() => setLegalTab(null)} />
      )}

      {store.profile.onboarded &&
        !awaitingEmailVerification &&
        firebaseUser &&
        !isMinorAccount &&
        !store.profile.gamingModeOnboardingDone && (
          <GamingOnboardingModal
            onConfirm={(enableGamingMode) => {
              void updateProfile({
                gamingMode: enableGamingMode,
                gamingModeOnboardingDone: true,
              }).catch(() => {});
              notify(
                enableGamingMode
                  ? 'Privat + Gaming-Modus aktiviert.'
                  : 'Privat-Modus ausgewählt.'
              );
            }}
            onDecideLater={() => {
              void updateProfile({ gamingModeOnboardingDone: true }).catch(() => {});
              notify('Du kannst den Gaming-Modus jederzeit in den Einstellungen aktivieren.');
            }}
          />
        )}

      {showSupportSecurity && (
        <SupportSecurityModal
          isLoggedIn={Boolean(firebaseUser)}
          userEmail={firebaseUser?.email || store.profile.contact}
          username={store.profile.username}
          ghostMode={store.profile.ghostMode}
          onToggleGhostMode={() => {
            const next = !store.profile.ghostMode;
            void updateProfile({ ghostMode: next }).catch(() => {});
            notify(
              next
                ? 'Ghost-Modus aktiviert: Lesebestätigung & Status pausiert.'
                : 'Ghost-Modus deaktiviert.'
            );
          }}
          onOpenSecretVault={() => setShowVault(true)}
          onOpenSettings={() => setShowSettings(true)}
          onOpenSupportChat={() => {
            setStore((prev) => ({
              ...prev,
              chats: ensureSupportThread(prev.chats),
            }));
            setYakiOpen(false);
            setActiveChatId(SUPPORT_CHAT_ID);
          }}
          onClose={() => setShowSupportSecurity(false)}
        />
      )}
    </div>
  );
}
