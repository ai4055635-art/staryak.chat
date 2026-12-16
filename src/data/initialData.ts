import { StarYakStore } from '../types';

export const INITIAL_STORE: StarYakStore = {
  profile: {
    name: '',
    username: '',
    contact: '',
    avatarInitials: '',
    avatarColor: '#4F5BD5',
    workspace: 'Privat',
    ghostMode: false,
    secretPin: '1234',
    onboarded: false,
    aiTone: 'locker',
    gamingMode: false,
    gamingModeOnboardingDone: false,
    ageConfirmed16: false,
    ageGroup: 'adult_16_plus',
    parentVerificationStatus: 'not_required',
    accountStatus: 'active',
    minorSafetyMode: false,
  },
  yakiMessages: [],
  chats: [],
};
