export type AccountMode = 'combo' | 'gaming_hub' | 'personal';
export interface AccountModeOption {
  id: AccountMode;
  title: string;
  description: string;
  features: string[];
}

export const ACCOUNT_MODE_OPTIONS: AccountModeOption[] = [
  {
    id: 'combo',
    title: 'StarYak Chat',
    description: 'Private Direktchats und Gruppen mit Telefonie in einer App.',
    features: [
      'Private Chats & Gruppen über @benutzername',
      'Sprach- und Videoanrufe zwischen StarYak-Nutzern',
      'Nachrichten in Echtzeit über Supabase',
    ],
  },
  {
    id: 'personal',
    title: 'Nur Personal',
    description: 'Nur private Direktchats und private Gruppen über @benutzername.',
    features: [
      'Private Direktchats',
      'Private Gruppen',
      'Volle Kontrolle über deine privaten Chats',
    ],
  },
];

export function isAccountMode(value: unknown): value is AccountMode {
  return value === 'combo' || value === 'gaming_hub' || value === 'personal';
}

export function accountModeLabel(mode: AccountMode | null): string {
  if (mode === 'gaming_hub') return 'StarYak Chat';
  const found = ACCOUNT_MODE_OPTIONS.find((option) => option.id === mode);
  return found ? found.title : 'Nicht gewählt';
}
