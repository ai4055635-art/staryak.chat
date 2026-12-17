import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ChatMessage,
  ChatThread,
  DiscordServer,
  StarYakStore,
  UserProfile,
  YakiMessage,
} from '../types';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 128);
  return cleaned || `id-${Date.now()}`;
}

export function normalizeUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export function isValidUsernameFormat(raw: string): boolean {
  const clean = normalizeUsername(raw);
  return /^[a-z0-9_.]{3,32}$/.test(clean);
}

export async function resolveEmailForUsername(rawHandle: string): Promise<string | null> {
  const clean = normalizeUsername(rawHandle);
  if (!isValidUsernameFormat(clean)) return null;
  const path = `usernames/${clean}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    if (!snap.exists()) return null;
    const data = snap.data() as { email?: string };
    return data.email ? String(data.email) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function isUsernameAvailable(rawHandle: string): Promise<boolean> {
  const clean = normalizeUsername(rawHandle);
  if (!isValidUsernameFormat(clean)) return false;
  const path = `usernames/${clean}`;
  try {
    const snap = await getDoc(doc(db, 'usernames', clean));
    return !snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function claimUsernameInFirestore(
  uid: string,
  rawHandle: string,
  email: string
): Promise<void> {
  const clean = normalizeUsername(rawHandle);
  if (!isValidUsernameFormat(clean)) {
    throw new Error('Ungültiger @benutzername (3–32 Zeichen, a-z, 0-9, _ oder .).');
  }
  const path = `usernames/${clean}`;
  try {
    await setDoc(doc(db, 'usernames', clean), {
      uid,
      username: clean,
      email: email.trim().toLowerCase().slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUsernameInFirestore(
  uid: string,
  oldHandle: string,
  newHandle: string,
  email: string
): Promise<void> {
  const oldClean = normalizeUsername(oldHandle);
  const newClean = normalizeUsername(newHandle);
  if (!isValidUsernameFormat(newClean)) {
    throw new Error('Ungültiger @benutzername (3–32 Zeichen, a-z, 0-9, _ oder .).');
  }
  if (oldClean === newClean) return;

  const newSnap = await getDoc(doc(db, 'usernames', newClean));
  if (newSnap.exists()) {
    const existingData = newSnap.data() as { uid?: string };
    if (existingData.uid !== uid) {
      throw new Error(`@${newClean} ist leider schon vergeben.`);
    }
  }

  await claimUsernameInFirestore(uid, newClean, email);
  if (oldClean && isValidUsernameFormat(oldClean)) {
    try {
      await deleteDoc(doc(db, 'usernames', oldClean));
    } catch {
      // Ignore cleanup failure for previous handle
    }
  }
}

function serializeChatThread(uid: string, chat: ChatThread, isCreate: boolean) {
  const validFolder =
    chat.folder === 'Arbeit' || chat.folder === 'Familie' || chat.folder === 'Kanäle'
      ? chat.folder
      : 'Privat';
  const validAccent =
    chat.accentColor === 'emerald' ||
    chat.accentColor === 'amber' ||
    chat.accentColor === 'rose' ||
    chat.accentColor === 'sky'
      ? chat.accentColor
      : 'indigo';
  const validTimer =
    chat.disappearingTimer === '24h' ||
    chat.disappearingTimer === '7d' ||
    chat.disappearingTimer === '90d'
      ? chat.disappearingTimer
      : 'off';

  const base: Record<string, unknown> = {
    ownerId: uid,
    name: (chat.name || 'Chat').slice(0, 100),
    initials: (chat.initials || 'SY').slice(0, 4),
    avatarColor: (chat.avatarColor || '#4F5BD5').slice(0, 20),
    isStarred: Boolean(chat.isStarred),
    isMuted: Boolean(chat.isMuted),
    isArchived: Boolean(chat.isArchived),
    isLocked: Boolean(chat.isLocked),
    folder: validFolder,
    unreadCount: Math.max(0, Math.min(100000, Number(chat.unreadCount) || 0)),
    lastPreview: (chat.lastPreview || '').slice(0, 300),
    lastTime: (chat.lastTime || '').slice(0, 20),
    lastTimestamp: Number(chat.lastTimestamp) || Date.now(),
    statusText: (chat.statusText || 'Online').slice(0, 140),
    accentColor: validAccent,
    disappearingTimer: validTimer,
    participants: (chat.participants || []).slice(0, 25).map((p) => String(p).slice(0, 80)),
    updatedAt: serverTimestamp(),
  };

  if (chat.starNote) {
    base.starNote = {
      text: (chat.starNote.text || '').slice(0, 500),
      author: (chat.starNote.author || '').slice(0, 80),
      updatedAt: (chat.starNote.updatedAt || '').slice(0, 40),
    };
  } else if (!isCreate) {
    base.starNote = deleteField();
  }

  if (isCreate) {
    base.isGroup = Boolean(chat.isGroup);
    base.isChannel = Boolean(chat.isChannel);
    base.createdAt = serverTimestamp();
  }

  return base;
}

function serializeMediaForFirestore(media: NonNullable<ChatMessage['media']>) {
  const safeUrl =
    media.url && !media.url.startsWith('data:') && !media.url.startsWith('blob:')
      ? media.url.slice(0, 500)
      : '';
  return {
    url: safeUrl,
    caption: (media.caption || '').slice(0, 400),
    viewOnce: Boolean(media.viewOnce),
    viewed: Boolean(media.viewed),
  };
}

function serializeChatMessage(uid: string, chatId: string, msg: ChatMessage, isCreate: boolean) {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    chatId: sanitizeId(chatId),
    senderId: (msg.senderId || 'me').slice(0, 128),
    senderName: (msg.senderName || 'Ich').slice(0, 80),
    isMe: Boolean(msg.isMe),
    type: msg.type,
    text: (msg.text || '').slice(0, 4000),
    time: (msg.time || '').slice(0, 20),
    timestamp: Number(msg.timestamp) || Date.now(),
    status: msg.status || 'sent',
    updatedAt: serverTimestamp(),
  };

  if (msg.deletedForAll !== undefined) payload.deletedForAll = Boolean(msg.deletedForAll);
  if (msg.translatedText !== undefined) payload.translatedText = msg.translatedText.slice(0, 4000);
  if (msg.reminderText !== undefined) payload.reminderText = msg.reminderText.slice(0, 120);
  if (msg.disappearing !== undefined) payload.disappearing = Boolean(msg.disappearing);
  if (msg.replyTo) payload.replyTo = msg.replyTo;
  if (msg.reactions) payload.reactions = msg.reactions;
  if (msg.voice) {
    payload.voice = {
      durationSec: msg.voice.durationSec,
      transcript: (msg.voice.transcript || '').slice(0, 2000),
      waveform: (msg.voice.waveform || []).slice(0, 64),
    };
  }
  if (msg.media) payload.media = serializeMediaForFirestore(msg.media);
  if (msg.location) payload.location = msg.location;
  if (msg.poll) payload.poll = msg.poll;
  if (msg.event) payload.event = msg.event;
  if (msg.expense) payload.expense = msg.expense;

  if (isCreate) {
    payload.createdAt = serverTimestamp();
  }

  return payload;
}

function serializeProfileFields(_uid: string, profile: UserProfile) {
  const cleanPin = (profile.secretPin || '1234').replace(/[^0-9]/g, '').padEnd(4, '0').slice(0, 4);
  const validWorkspace = profile.workspace === 'Arbeit' ? 'Arbeit' : 'Privat';
  const validAiTone =
    profile.aiTone === 'sachlich' || profile.aiTone === 'kreativ' ? profile.aiTone : 'locker';
  const validParentStatus =
    profile.parentVerificationStatus === 'wartet_auf_eltern' ||
    profile.parentVerificationStatus === 'pending' ||
    profile.parentVerificationStatus === 'in_review' ||
    profile.parentVerificationStatus === 'approved' ||
    profile.parentVerificationStatus === 'rejected'
      ? profile.parentVerificationStatus
      : 'not_required';

  const isMinor = profile.ageGroup === '13-15' || profile.ageGroup === 'under_16';
  const validAgeGroup =
    profile.ageGroup === '13-15'
      ? '13-15'
      : profile.ageGroup === 'unter13'
      ? 'unter13'
      : profile.ageGroup === 'under_16'
      ? 'under_16'
      : profile.ageGroup === 'ab16'
      ? 'ab16'
      : 'ab16';

  const validAccountStatus =
    profile.accountStatus === 'wartet_auf_eltern' || profile.accountStatus === 'locked_pending_parent'
      ? (profile.accountStatus === 'wartet_auf_eltern' ? 'wartet_auf_eltern' : 'locked_pending_parent')
      : (profile.accountStatus === 'aktiv' ? 'aktiv' : 'active');

  const safeVerifiedAt =
    typeof profile.verifiedAt === 'number' && Number.isFinite(profile.verifiedAt)
      ? profile.verifiedAt
      : 0;

  const payload: Record<string, unknown> = {
    ownerId: _uid,
    name: (profile.name || '').slice(0, 80),
    username: normalizeUsername(profile.username || '').slice(0, 32),
    contact: (profile.contact || '').slice(0, 120),
    avatarInitials: (profile.avatarInitials || '').slice(0, 4),
    avatarColor: (profile.avatarColor || '#4F5BD5').slice(0, 20),
    avatarEmoji: (profile.avatarEmoji || '').slice(0, 16),
    workspace: validWorkspace,
    ghostMode: isMinor ? true : Boolean(profile.ghostMode),
    secretPin: cleanPin,
    onboarded: Boolean(profile.onboarded),
    aiTone: validAiTone,
    gamingMode: isMinor ? false : Boolean(profile.gamingMode),
    gamingModeOnboardingDone: Boolean(profile.gamingModeOnboardingDone),
    ageConfirmed16: Boolean(profile.ageConfirmed16),
    ageGroup: validAgeGroup,
    parentVerificationStatus: validParentStatus,
    accountStatus: validAccountStatus,
    parentVerificationId: (profile.parentVerificationId || '').slice(0, 128),
    parentRejectionReason: (profile.parentRejectionReason || '').slice(0, 300),
    verifiedAt: safeVerifiedAt,
    minorSafetyMode: isMinor ? true : Boolean(profile.minorSafetyMode),
    termsVersion: (profile.termsVersion || '2026.1').slice(0, 32),
    allowStrangersDM: isMinor ? false : Boolean(profile.allowStrangersDM ?? true),
    updatedAt: serverTimestamp(),
  };

  // Delete parent email upon decision (approved or rejected)
  if (profile.parentVerificationStatus === 'approved' || profile.parentVerificationStatus === 'rejected') {
    payload.parentEmail = '';
  } else if (profile.parentEmail) {
    payload.parentEmail = profile.parentEmail.trim().toLowerCase().slice(0, 120);
  } else {
    payload.parentEmail = '';
  }

  if (profile.parentConsentToken) {
    payload.parentConsentToken = profile.parentConsentToken.slice(0, 128);
  }
  if (profile.parentTokenExpiresAt) {
    payload.parentTokenExpiresAt = profile.parentTokenExpiresAt;
  }
  if (profile.birthDate) {
    payload.birthDate = profile.birthDate.slice(0, 10);
  }

  return payload;
}

export async function loadUserStoreFromFirestore(uid: string): Promise<StarYakStore | null> {
  const userPath = `users/${uid}`;
  try {
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (!userSnap.exists()) {
      return null;
    }

    const userData = userSnap.data() as Record<string, unknown>;
    const profile: UserProfile = {
      name: String(userData.name || ''),
      username: String(userData.username || ''),
      contact: String(userData.contact || ''),
      avatarInitials: String(userData.avatarInitials || ''),
      avatarColor: String(userData.avatarColor || '#4F5BD5'),
      avatarEmoji: userData.avatarEmoji ? String(userData.avatarEmoji) : undefined,
      workspace: userData.workspace === 'Arbeit' ? 'Arbeit' : 'Privat',
      ghostMode: Boolean(userData.ghostMode),
      secretPin: String(userData.secretPin || '1234'),
      onboarded: Boolean(userData.onboarded),
      aiTone:
        userData.aiTone === 'sachlich' || userData.aiTone === 'kreativ'
          ? userData.aiTone
          : 'locker',
      gamingMode: Boolean(userData.gamingMode),
      gamingModeOnboardingDone: Boolean(userData.gamingModeOnboardingDone),
      ageConfirmed16: Boolean(userData.ageConfirmed16),
      birthDate: userData.birthDate ? String(userData.birthDate) : undefined,
      ageGroup:
        userData.ageGroup === '13-15'
          ? '13-15'
          : userData.ageGroup === 'unter13'
          ? 'unter13'
          : userData.ageGroup === 'under_16'
          ? 'under_16'
          : userData.ageGroup === 'ab16'
          ? 'ab16'
          : 'ab16',
      parentEmail: userData.parentEmail ? String(userData.parentEmail) : undefined,
      parentVerificationStatus:
        (userData.parentVerificationStatus as UserProfile['parentVerificationStatus']) ||
        'not_required',
      accountStatus:
        userData.accountStatus === 'wartet_auf_eltern'
          ? 'wartet_auf_eltern'
          : userData.accountStatus === 'locked_pending_parent'
          ? 'locked_pending_parent'
          : userData.accountStatus === 'aktiv'
          ? 'aktiv'
          : 'active',
      parentVerificationId: userData.parentVerificationId
        ? String(userData.parentVerificationId)
        : undefined,
      parentRejectionReason: userData.parentRejectionReason
        ? String(userData.parentRejectionReason)
        : undefined,
      verifiedAt: typeof userData.verifiedAt === 'number' ? userData.verifiedAt : undefined,
      minorSafetyMode: Boolean(userData.minorSafetyMode),
      termsVersion: userData.termsVersion ? String(userData.termsVersion) : '2026.1',
      parentConsentToken: userData.parentConsentToken ? String(userData.parentConsentToken) : undefined,
      parentTokenExpiresAt: typeof userData.parentTokenExpiresAt === 'number' ? userData.parentTokenExpiresAt : undefined,
      allowStrangersDM: userData.allowStrangersDM !== undefined ? Boolean(userData.allowStrangersDM) : true,
    };

    const chatsPath = `users/${uid}/chats`;
    const chatsQuery = query(
      collection(db, chatsPath),
      where('ownerId', '==', uid),
      orderBy('lastTimestamp', 'desc'),
      limit(100)
    );
    const chatSnaps = await getDocs(chatsQuery);

    const chats: ChatThread[] = await Promise.all(
      chatSnaps.docs.map(async (chatDoc) => {
        const d = chatDoc.data() as Record<string, unknown>;
        const msgPath = `users/${uid}/chats/${chatDoc.id}/messages`;
        const msgQuery = query(
          collection(db, msgPath),
          where('ownerId', '==', uid),
          where('chatId', '==', chatDoc.id),
          orderBy('timestamp', 'asc'),
          limit(200)
        );
        const msgSnaps = await getDocs(msgQuery);
        const messages: ChatMessage[] = msgSnaps.docs.map((mDoc) => {
          const md = mDoc.data() as Record<string, unknown>;
          return {
            id: mDoc.id,
            chatId: chatDoc.id,
            senderId: String(md.senderId || 'me'),
            senderName: String(md.senderName || 'Ich'),
            isMe: Boolean(md.isMe),
            type: md.type as ChatMessage['type'],
            text: String(md.text || ''),
            time: String(md.time || ''),
            timestamp: Number(md.timestamp || Date.now()),
            status: (md.status as ChatMessage['status']) || 'sent',
            deletedForAll: md.deletedForAll as boolean | undefined,
            translatedText: md.translatedText as string | undefined,
            reminderText: md.reminderText as string | undefined,
            disappearing: md.disappearing as boolean | undefined,
            replyTo: md.replyTo as ChatMessage['replyTo'],
            reactions: md.reactions as ChatMessage['reactions'],
            voice: md.voice as ChatMessage['voice'],
            media: md.media as ChatMessage['media'],
            location: md.location as ChatMessage['location'],
            poll: md.poll as ChatMessage['poll'],
            event: md.event as ChatMessage['event'],
            expense: md.expense as ChatMessage['expense'],
          };
        });

        return {
          id: chatDoc.id,
          name: String(d.name || 'Chat'),
          initials: String(d.initials || 'SY'),
          avatarColor: String(d.avatarColor || '#4F5BD5'),
          isGroup: Boolean(d.isGroup),
          isChannel: Boolean(d.isChannel),
          isStarred: Boolean(d.isStarred),
          isMuted: Boolean(d.isMuted),
          isArchived: Boolean(d.isArchived),
          isLocked: Boolean(d.isLocked),
          folder: (d.folder as ChatThread['folder']) || 'Privat',
          unreadCount: Number(d.unreadCount || 0),
          lastPreview: String(d.lastPreview || ''),
          lastTime: String(d.lastTime || ''),
          lastTimestamp: Number(d.lastTimestamp || Date.now()),
          statusText: String(d.statusText || 'Online'),
          accentColor: (d.accentColor as ChatThread['accentColor']) || 'indigo',
          disappearingTimer: (d.disappearingTimer as ChatThread['disappearingTimer']) || 'off',
          participants: Array.isArray(d.participants) ? d.participants.map(String) : [],
          starNote: d.starNote as ChatThread['starNote'],
          messages,
        };
      })
    );

    const yakiPath = `users/${uid}/yakiMessages`;
    const yakiQuery = query(
      collection(db, yakiPath),
      where('ownerId', '==', uid),
      limit(100)
    );
    const yakiSnaps = await getDocs(yakiQuery);
    const yakiMessages: YakiMessage[] = yakiSnaps.docs
      .map((yd) => {
        const d = yd.data() as Record<string, unknown>;
        return {
          id: yd.id,
          role: d.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          text: String(d.text || ''),
          time: String(d.time || ''),
        };
      })
      .sort((a, b) => a.id.localeCompare(b.id));

    return { profile, chats, yakiMessages };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }
}

const ALLOWED_PROFILE_DOC_KEYS = new Set([
  'ownerId',
  'name',
  'username',
  'contact',
  'avatarInitials',
  'avatarColor',
  'avatarEmoji',
  'workspace',
  'ghostMode',
  'secretPin',
  'onboarded',
  'aiTone',
  'gamingMode',
  'gamingModeOnboardingDone',
  'ageConfirmed16',
  'birthDate',
  'ageGroup',
  'parentEmail',
  'parentVerificationStatus',
  'accountStatus',
  'parentVerificationId',
  'parentRejectionReason',
  'verifiedAt',
  'minorSafetyMode',
  'termsVersion',
  'parentConsentToken',
  'parentTokenExpiresAt',
  'allowStrangersDM',
  'createdAt',
  'updatedAt',
]);

export async function saveProfileToFirestore(uid: string, profile: UserProfile): Promise<void> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  try {
    const existing = await getDoc(ref);
    const data = serializeProfileFields(uid, profile);

    if (!existing.exists()) {
      await setDoc(ref, { ...data, createdAt: serverTimestamp() });
      return;
    }

    const existingData = (existing.data() || {}) as Record<string, unknown>;
    const hasDeprecatedKeys = Object.keys(existingData).some(
      (k) => k !== 'diditSessionId' && !ALLOWED_PROFILE_DOC_KEYS.has(k)
    );
    const missingRequiredImmutable = !existingData.ownerId || !existingData.createdAt;
    const canSafelyRecreate =
      data.ageGroup !== 'under_16' || data.parentVerificationStatus === 'pending';

    if ((hasDeprecatedKeys || missingRequiredImmutable) && canSafelyRecreate) {
      await deleteDoc(ref);
      await setDoc(ref, { ...data, createdAt: serverTimestamp() });
      return;
    }

    const updateFields: Record<string, unknown> = { ...data };
    delete updateFields.ownerId;
    if ('diditSessionId' in existingData) {
      updateFields.diditSessionId = deleteField();
    }

    try {
      await updateDoc(ref, updateFields);
    } catch (updateErr) {
      const code = String((updateErr as { code?: string })?.code || '');
      if (code === 'permission-denied' && canSafelyRecreate) {
        await deleteDoc(ref);
        await setDoc(ref, { ...data, createdAt: serverTimestamp() });
      } else {
        throw updateErr;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function createChatInFirestore(
  uid: string,
  profile: UserProfile,
  chat: ChatThread
): Promise<void> {
  const chatId = sanitizeId(chat.id);
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    const batch = writeBatch(db);
    if (!userSnap.exists()) {
      batch.set(userRef, {
        ...serializeProfileFields(uid, profile),
        createdAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'users', uid, 'chats', chatId), serializeChatThread(uid, chat, true));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateChatInFirestore(uid: string, chat: ChatThread): Promise<void> {
  const chatId = sanitizeId(chat.id);
  const path = `users/${uid}/chats/${chatId}`;
  try {
    const updatePayload = serializeChatThread(uid, chat, false);
    delete updatePayload.ownerId;
    await updateDoc(doc(db, 'users', uid, 'chats', chatId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addMessageToFirestore(
  uid: string,
  chat: ChatThread,
  msg: ChatMessage
): Promise<void> {
  const chatId = sanitizeId(chat.id);
  const msgId = sanitizeId(msg.id);
  const path = `users/${uid}/chats/${chatId}/messages/${msgId}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'users', uid, 'chats', chatId, 'messages', msgId),
      serializeChatMessage(uid, chatId, msg, true)
    );
    const chatUpdate = serializeChatThread(uid, chat, false);
    delete chatUpdate.ownerId;
    batch.update(doc(db, 'users', uid, 'chats', chatId), chatUpdate);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateMessageInFirestore(
  uid: string,
  chatId: string,
  msg: ChatMessage
): Promise<void> {
  const safeChatId = sanitizeId(chatId);
  const msgId = sanitizeId(msg.id);
  const path = `users/${uid}/chats/${safeChatId}/messages/${msgId}`;
  try {
    const patch: Record<string, unknown> = {
      text: (msg.text || '').slice(0, 4000),
      status: msg.status,
      updatedAt: serverTimestamp(),
    };
    if (msg.deletedForAll !== undefined) patch.deletedForAll = Boolean(msg.deletedForAll);
    patch.translatedText =
      msg.translatedText !== undefined ? msg.translatedText.slice(0, 4000) : deleteField();
    if (msg.reminderText !== undefined) patch.reminderText = msg.reminderText.slice(0, 120);
    if (msg.reactions !== undefined) patch.reactions = msg.reactions;
    if (msg.voice !== undefined) {
      patch.voice = {
        durationSec: msg.voice.durationSec,
        transcript: (msg.voice.transcript || '').slice(0, 2000),
        waveform: (msg.voice.waveform || []).slice(0, 64),
      };
    }
    if (msg.media !== undefined) patch.media = serializeMediaForFirestore(msg.media);
    if (msg.poll !== undefined) patch.poll = msg.poll;
    if (msg.event !== undefined) patch.event = msg.event;

    await updateDoc(doc(db, 'users', uid, 'chats', safeChatId, 'messages', msgId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addYakiMessageToFirestore(
  uid: string,
  profile: UserProfile,
  msg: YakiMessage
): Promise<void> {
  const msgId = sanitizeId(msg.id);
  const path = `users/${uid}/yakiMessages/${msgId}`;
  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    const batch = writeBatch(db);
    if (!userSnap.exists()) {
      batch.set(userRef, {
        ...serializeProfileFields(uid, profile),
        createdAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'users', uid, 'yakiMessages', msgId), {
      ownerId: uid,
      role: msg.role,
      text: (msg.text || '').slice(0, 8000),
      time: (msg.time || '').slice(0, 20),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearYakiMessagesInFirestore(uid: string): Promise<void> {
  const path = `users/${uid}/yakiMessages`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(100));
    const snaps = await getDocs(q);
    await Promise.all(snaps.docs.map((d) => deleteDoc(d.ref)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearAllUserDataInFirestore(uid: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    const userRef = doc(db, 'users', uid);
    const userSnap = await getDoc(userRef);
    const username = userSnap.exists()
      ? normalizeUsername(String((userSnap.data() as { username?: string }).username || ''))
      : '';

    const chatsQ = query(collection(db, `users/${uid}/chats`), where('ownerId', '==', uid), limit(100));
    const chatSnaps = await getDocs(chatsQ);
    for (const chatDoc of chatSnaps.docs) {
      const msgsQ = query(
        collection(db, `users/${uid}/chats/${chatDoc.id}/messages`),
        where('ownerId', '==', uid),
        where('chatId', '==', chatDoc.id),
        limit(200)
      );
      const msgSnaps = await getDocs(msgsQ);
      await Promise.all(msgSnaps.docs.map((m) => deleteDoc(m.ref)));
      await deleteDoc(chatDoc.ref);
    }
    const discordQ = query(
      collection(db, `users/${uid}/discordServers`),
      where('ownerId', '==', uid),
      limit(30)
    );
    const discordSnaps = await getDocs(discordQ);
    await Promise.all(discordSnaps.docs.map((d) => deleteDoc(d.ref)));
    await clearYakiMessagesInFirestore(uid);
    if (username && isValidUsernameFormat(username)) {
      await deleteDoc(doc(db, 'usernames', username)).catch(() => {});
    }
    if (userSnap.exists()) {
      await deleteDoc(userRef);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadDiscordServersFromFirestore(uid: string): Promise<DiscordServer[]> {
  const path = `users/${uid}/discordServers`;
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(30));
    const snaps = await getDocs(q);
    const list: DiscordServer[] = [];
    for (const d of snaps.docs) {
      const data = d.data() as Record<string, unknown>;
      try {
        const parsed = JSON.parse(String(data.stateJson || '{}')) as Partial<DiscordServer>;
        list.push({
          id: d.id,
          name: String(data.name || 'Server'),
          initials: String(data.initials || 'SV'),
          iconEmoji: String(data.iconEmoji || '🎮'),
          accentColor: String(data.accentColor || '#5865F2'),
          description: String(data.description || ''),
          region: String(data.region || 'Frankfurt (EU-Central)'),
          boostLevel: Number(data.boostLevel || 0),
          boostCount: Number(data.boostCount || 0),
          linkedGuildId: data.linkedGuildId ? String(data.linkedGuildId) : undefined,
          categories: Array.isArray(parsed.categories) ? parsed.categories : [],
          channels: Array.isArray(parsed.channels) ? parsed.channels : [],
          roles: Array.isArray(parsed.roles) ? parsed.roles : [],
          members: Array.isArray(parsed.members) ? parsed.members : [],
          messagesByChannel:
            parsed.messagesByChannel && typeof parsed.messagesByChannel === 'object'
              ? parsed.messagesByChannel
              : {},
          invites: Array.isArray(parsed.invites) ? parsed.invites : [],
        });
      } catch {
        // Ignore malformed server doc
      }
    }
    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveDiscordServerToFirestore(
  uid: string,
  profile: UserProfile,
  server: DiscordServer
): Promise<void> {
  const serverId = sanitizeId(server.id);
  const path = `users/${uid}/discordServers/${serverId}`;
  try {
    const stateJson = JSON.stringify({
      categories: server.categories,
      channels: server.channels,
      roles: server.roles,
      members: server.members,
      messagesByChannel: server.messagesByChannel,
      invites: server.invites,
    }).slice(0, 395000);

    const payload: Record<string, unknown> = {
      ownerId: uid,
      name: (server.name || 'Server').slice(0, 100),
      initials: (server.initials || 'SV').slice(0, 4),
      iconEmoji: (server.iconEmoji || '🎮').slice(0, 16),
      accentColor: (server.accentColor || '#5865F2').slice(0, 20),
      description: (server.description || '').slice(0, 300),
      region: (server.region || 'Frankfurt (EU-Central)').slice(0, 40),
      boostLevel: Math.max(0, Math.min(3, Number(server.boostLevel) || 0)),
      boostCount: Math.max(0, Math.min(1000, Number(server.boostCount) || 0)),
      stateJson,
      updatedAt: serverTimestamp(),
    };
    if (server.linkedGuildId) {
      payload.linkedGuildId = server.linkedGuildId.slice(0, 40);
    }

    const userRef = doc(db, 'users', uid);
    const serverRef = doc(db, 'users', uid, 'discordServers', serverId);
    const [userSnap, serverSnap] = await Promise.all([getDoc(userRef), getDoc(serverRef)]);

    const batch = writeBatch(db);
    if (!userSnap.exists()) {
      batch.set(userRef, {
        ...serializeProfileFields(uid, profile),
        createdAt: serverTimestamp(),
      });
    }
    if (!serverSnap.exists()) {
      batch.set(serverRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      const updatePatch = { ...payload };
      delete updatePatch.ownerId;
      batch.update(serverRef, updatePatch);
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDiscordServerFromFirestore(
  uid: string,
  serverId: string
): Promise<void> {
  const safeId = sanitizeId(serverId);
  const path = `users/${uid}/discordServers/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'discordServers', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
