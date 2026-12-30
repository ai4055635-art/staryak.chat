/** personal = nur Chat, gaming_hub = startet bei den Spielrunden, combo = beides. */
export type AccountMode = 'personal' | 'gaming_hub' | 'combo';

export interface AccountModeOption {
  id: AccountMode;
  title: string;
  description: string;
}

export const DEFAULT_ACCOUNT_MODE: AccountMode = 'personal';

export const ACCOUNT_MODE_OPTIONS: AccountModeOption[] = [
  { id: 'personal', title: 'Privat', description: 'Schreiben und telefonieren mit Freunden und Familie.' },
  { id: 'gaming_hub', title: 'Gaming', description: 'Startet bei den Spielrunden. Chats sind auch dabei.' },
  { id: 'combo', title: 'Beides', description: 'Startet bei deinen Chats, mit Spielrunden dazu.' },
];

export function isAccountMode(value: unknown): value is AccountMode {
  return ACCOUNT_MODE_OPTIONS.some((option) => option.id === value);
}

export function accountModeLabel(mode: string | null): string {
  return ACCOUNT_MODE_OPTIONS.find((option) => option.id === mode)?.title ?? 'Nicht gewählt';
}

export const showsGames = (mode: AccountMode | null | undefined): boolean => mode !== 'personal';
