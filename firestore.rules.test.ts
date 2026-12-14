/**
 * Phase 0 Security Test Matrix for StarYak Chat Firestore Rules.
 * Verifies that all 12 adversarial payloads are rejected with PERMISSION_DENIED.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Cross-User Profile Read',
    path: '/users/userA',
    operation: 'get',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified Email Write',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: false },
    payload: { ownerId: 'userA', name: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Owner Spoofing on Create',
    path: '/users/userA/chats/chat1',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userB', name: 'Spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Profile Create',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Shadow Update Injection on Chat Update',
    path: '/users/userA/chats/chat1',
    operation: 'update',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userB', ghostFlag: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client-Forged Timestamp',
    path: '/users/userA/chats/chat1',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Document ID Poisoning',
    path: `/users/userA/chats/${'x'.repeat(160)}`,
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', name: 'Long ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Invalid Secret PIN Format',
    path: '/users/userA',
    operation: 'update',
    auth: { uid: 'userA', email_verified: true },
    payload: { secretPin: 'abcd' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Unbounded Array Bomb in Participants',
    path: '/users/userA/chats/chat1',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', participants: Array.from({ length: 30 }, (_, i) => `u${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Orphaned Message Write Without Parent Chat',
    path: '/users/userA/chats/missing-chat/messages/msg1',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', chatId: 'missing-chat', text: 'hi' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Message ChatId Path Mismatch',
    path: '/users/userA/chats/chat1/messages/msg1',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', chatId: 'chat2', text: 'mismatch' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Text Size Exhaustion Attack',
    path: '/users/userA/chats/chat1/messages/msg1',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: { ownerId: 'userA', chatId: 'chat1', text: 'A'.repeat(4500) },
    expected: 'PERMISSION_DENIED',
  },
];
