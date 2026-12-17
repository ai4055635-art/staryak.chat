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
    title: 'StarYak Gaming Hub + Privat',
    description: 'Alles in einer App: private Chats und der StarYak Gaming Hub.',
    features: [
      'Private Chats & Gruppen über @benutzername',
      'StarYak Gaming Hub mit Discord-Kanälen',
      '„Sprachkanal in Discord öffnen“-Button',
    ],
  },
  {
    id: 'gaming_hub',
    title: 'Nur StarYak Gaming Hub',
    description: 'Startet direkt im StarYak Gaming Hub. Private Chats werden ausgeblendet.',
    features: [
      'Discord-Textkanäle lesen und schreiben',
      'Sprachkanäle direkt in Discord öffnen',
      'Private Chats bleiben gespeichert und sind ausgeblendet',
    ],
  },
  {
    id: 'personal',
    title: 'Nur Personal',
    description: 'Nur private Direktchats und private Gruppen über @benutzername.',
    features: [
      'Private Direktchats',
      'Private Gruppen',
      'Der StarYak Gaming Hub wird komplett ausgeblendet',
    ],
  },
];

export function isAccountMode(value: unknown): value is AccountMode {
  return value === 'combo' || value === 'gaming_hub' || value === 'personal';
}

export function accountModeLabel(mode: AccountMode | null): string {
  const found = ACCOUNT_MODE_OPTIONS.find((option) => option.id === mode);
  return found ? found.title : 'Nicht gewählt';
}
