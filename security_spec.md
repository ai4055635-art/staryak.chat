# StarYak Chat Security Specification (Phase 0)

## 1. Data Invariants
1. **Strict Ownership & Verified Email**: Every document under `/users/{userId}`, `/users/{userId}/chats/{chatId}`, `/users/{userId}/chats/{chatId}/messages/{messageId}`, and `/users/{userId}/yakiMessages/{messageId}` belongs strictly to `request.auth.uid == userId` with `request.auth.token.email_verified == true`.
2. **No Unverified or Blanket Reads**: No user can read, list, or probe another user's profile (`contact`, `secretPin`), chats, messages, or Yaki history.
3. **Referential & Subcollection Integrity**: A `ChatThreadDoc` cannot exist without an existing parent `UserProfileDoc`, and a `ChatMessageDoc` cannot exist without an existing parent `ChatThreadDoc` matching `chatId`.
4. **Immutable Ownership & Timestamps**: `ownerId`, `chatId`, and `createdAt` cannot be modified after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Bounded Payloads**: Every string, array (`participants.size() <= 25`), and document ID (`^[a-zA-Z0-9_\-]+$`, max 128 chars) is strictly size-constrained.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-User Profile Read**: User B (`uidB`) calls `getDoc('/users/uidA')` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: User A with `email_verified: false` attempts `setDoc('/users/uidA', ...)` -> `PERMISSION_DENIED`.
3. **Owner Spoofing on Create**: User A sets `ownerId: 'uidB'` inside `/users/uidA/chats/chat1` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: User A creates `/users/uidA` with extra ghost field `{ isAdmin: true }` -> `PERMISSION_DENIED`.
5. **Shadow Update Injection**: User A updates `/users/uidA/chats/chat1` modifying `ownerId` or injecting `{ hacked: true }` -> `PERMISSION_DENIED`.
6. **Client-Forged Timestamp**: User A creates `/users/uidA/chats/chat1` with `createdAt: Timestamp(2000-01-01)` instead of `serverTimestamp()` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: User A writes to `/users/uidA/chats/${'a'.repeat(200)}` or `chat$bad` -> `PERMISSION_DENIED`.
8. **Invalid PIN Format**: User A updates `secretPin` to `'abcd'` or `'12345'` -> `PERMISSION_DENIED`.
9. **Unbounded Array Bomb**: User A writes `participants` with 26+ elements or non-string element -> `PERMISSION_DENIED`.
10. **Orphaned Message Write**: User A creates `/users/uidA/chats/nonexistent/messages/m1` -> `PERMISSION_DENIED`.
11. **Message ChatId Mismatch**: Under `/users/uidA/chats/chat1/messages/m1`, payload has `chatId: 'chat2'` -> `PERMISSION_DENIED`.
12. **Text Exhaustion Attack**: User A writes `text` > 4000 chars on a message or > 300 chars on `lastPreview` -> `PERMISSION_DENIED`.
