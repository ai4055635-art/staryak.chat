import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { SITE_URL, isSupabaseConfigured, supabase } from '../lib/supabase';
import { mapAuthError, mapDataError } from '../lib/errors';
import { ensureRealtimeConnected, onAppResume } from '../lib/appResume';
import { isAccountMode, type AccountMode } from '../lib/modes';
import { disablePush, unregisterNativePush } from '../lib/push';

export interface Profile {
  id: string;
  username: string;
  account_mode: AccountMode | null;
  display_name: string;
  about: string;
  avatar_url: string | null;
  onboarded: boolean;
  last_seen_at: string | null;
  created_at: string;
}

export type AuthStatus = 'loading' | 'authenticated' | 'anonymous' | 'unconfigured';

export interface SignUpResult {
  needsEmailConfirmation: boolean;
}

export interface ProfilePatch {
  display_name?: string;
  about?: string;
  avatar_url?: string | null;
}

interface AuthContextValue {
  status: AuthStatus;
  configError: string | null;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  profileLoading: boolean;
  profileError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (
    email: string,
    password: string,
    displayName: string,
    username: string,
    recoveryCode: string
  ) => Promise<SignUpResult>;
  resetPasswordWithCode: (
    username: string,
    code: string,
    newPassword: string
  ) => Promise<void>;
  setRecoveryCode: (code: string) => Promise<void>;
  resendConfirmation: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateProfile: (patch: ProfilePatch) => Promise<void>;
  updateUsername: (username: string) => Promise<void>;
  setAccountMode: (mode: AccountMode) => Promise<void>;
  refreshProfile: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
}

const PROFILE_COLUMNS =
  'id, username, account_mode, display_name, about, avatar_url, onboarded, last_seen_at, created_at';
const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeProfileRow(data: unknown): Profile | null {
  if (!data) return null;
  const row = (Array.isArray(data) ? data[0] : data) as Partial<Profile> | null;
  if (!row || !row.id) return null;
  return {
    id: String(row.id),
    username: String(row.username || ''),
    // Alter Gaming-Hub-Modus gilt jetzt als normaler Chat-Modus.
    account_mode:
      isAccountMode(row.account_mode)
        ? row.account_mode === 'gaming_hub'
          ? 'combo'
          : row.account_mode
        : (row.account_mode as string | null) === 'personal'
          ? 'combo'
          : null,
    display_name: String(row.display_name || ''),
    about: String(row.about || ''),
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    onboarded: Boolean(row.onboarded),
    last_seen_at: row.last_seen_at ? String(row.last_seen_at) : null,
    created_at: row.created_at ? String(row.created_at) : new Date().toISOString(),
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session ?? null);
        setAuthReady(true);
      })
      .catch(() => {
        if (active) setAuthReady(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
      setAuthReady(true);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const userId = session?.user?.id ?? null;
  const userEmail = session?.user?.email ?? '';
  const userMetaName =
    typeof session?.user?.user_metadata?.display_name === 'string'
      ? session.user.user_metadata.display_name
      : '';
  const userMetaUsername =
    typeof session?.user?.user_metadata?.username === 'string'
      ? session.user.user_metadata.username
      : '';

  const loadProfile = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!supabase || !userId) {
        setProfile(null);
        setProfileLoading(false);
        setProfileError(null);
        return;
      }
      if (!options?.silent) setProfileLoading(true);
      setProfileError(null);
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select(PROFILE_COLUMNS)
          .eq('id', userId)
          .maybeSingle();
        if (error) throw error;

        let row = normalizeProfileRow(data);
        if (!row) {
          const fallbackName =
            userMetaName.trim() || (userEmail ? userEmail.split('@')[0] : '') || 'StarYak Nutzer';
          const { data: ensured, error: ensureError } = await supabase.rpc('ensure_profile', {
            p_display_name: fallbackName,
            p_username: userMetaUsername || null,
          });
          if (ensureError) throw ensureError;
          row = normalizeProfileRow(ensured);
        }
        setProfile(row);
        void supabase.rpc('touch_last_seen').then(
          () => undefined,
          () => undefined
        );
      } catch (error) {
        setProfileError(mapDataError(error, 'Profil konnte nicht geladen werden.'));
      } finally {
        setProfileLoading(false);
      }
    },
    [userId, userEmail, userMetaName, userMetaUsername]
  );

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setProfileLoading(false);
      setProfileError(null);
      return;
    }
    void loadProfile();
  }, [userId, loadProfile]);

  // Nach längerem Hintergrund die Sitzung auffrischen und Realtime neu verbinden.
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    return onAppResume(() => {
      void client.auth
        .getSession()
        .then(({ data }) => {
          if (data.session) ensureRealtimeConnected(client);
        })
        .catch(() => undefined);
    });
  }, []);

  const signIn = useCallback(async (identifier: string, password: string) => {
    if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
    const clean = identifier.trim().toLowerCase();
    let email = clean;
    if (!clean.includes('@')) {
      const { data, error: lookupError } = await supabase.rpc('sy_login_username', {
        p_username: clean.replace(/^@+/, ''),
        p_password: password,
      });
      if (lookupError) throw new Error(mapDataError(lookupError, 'Anmeldung fehlgeschlagen.'));
      const resolved = typeof data === 'string' ? data.trim() : '';
      if (!resolved) {
        throw new Error('Benutzername oder Passwort ist falsch.');
      }
      email = resolved.toLowerCase();
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw new Error(mapAuthError(error));
    setSession(data.session ?? null);
    setAuthReady(true);
  }, []);

  const signUp = useCallback(
    async (
      email: string,
      password: string,
      displayName: string,
      username: string,
      recoveryCode: string
    ): Promise<SignUpResult> => {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      const cleanName = displayName.trim().slice(0, 60);
      const cleanUsername = username.trim().toLowerCase();
      const cleanRecoveryCode = recoveryCode.trim().toUpperCase();
      if (!USERNAME_PATTERN.test(cleanUsername)) {
        throw new Error(
          'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.'
        );
      }
      if (cleanRecoveryCode.length < 8 || cleanRecoveryCode.length > 32) {
        throw new Error('Der Wiederherstellungscode muss 8 bis 32 Zeichen haben.');
      }
      // Ohne E-Mail: interne Adresse aus dem eindeutigen Benutzernamen.
      const cleanEmail = email.trim().toLowerCase();
      const signupEmail = cleanEmail || `${cleanUsername}@users.staryak.chat`;
      const { data, error } = await supabase.auth.signUp({
        email: signupEmail,
        password,
        options: {
          data: { display_name: cleanName, username: cleanUsername },
          emailRedirectTo: SITE_URL,
        },
      });
      if (error) throw new Error(mapAuthError(error));
      if (data.session) {
        const { error: codeError } = await supabase.rpc('sy_set_recovery_code', {
          p_code: cleanRecoveryCode,
        });
        if (codeError) {
          throw new Error(
            mapDataError(codeError, 'Wiederherstellungscode konnte nicht gespeichert werden.')
          );
        }
        setSession(data.session);
        setAuthReady(true);
        return { needsEmailConfirmation: false };
      }
      return { needsEmailConfirmation: true };
    },
    []
  );

  const setRecoveryCode = useCallback(async (code: string) => {
    if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
    const clean = code.trim().toUpperCase();
    if (clean.length < 8 || clean.length > 32) {
      throw new Error('Der Wiederherstellungscode muss 8 bis 32 Zeichen haben.');
    }
    const { data, error } = await supabase.rpc('sy_set_recovery_code', { p_code: clean });
    if (error) {
      throw new Error(mapDataError(error, 'Wiederherstellungscode konnte nicht gespeichert werden.'));
    }
    if (data !== true) {
      throw new Error('Wiederherstellungscode konnte nicht gespeichert werden.');
    }
  }, []);

  const resetPasswordWithCode = useCallback(
    async (username: string, code: string, newPassword: string) => {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      const { data, error } = await supabase.rpc('sy_reset_password_with_code', {
        p_username: username.trim().toLowerCase().replace(/^@+/, ''),
        p_code: code.trim().toUpperCase(),
        p_new_password: newPassword,
      });
      if (error) throw new Error(mapDataError(error, 'Passwort konnte nicht zurückgesetzt werden.'));
      if (data !== true) throw new Error('Passwort konnte nicht zurückgesetzt werden.');
    },
    []
  );

  const resendConfirmation = useCallback(async (email: string) => {
    if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) throw new Error('Bitte gib zuerst deine E-Mail-Adresse ein.');
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: cleanEmail,
      options: {
        emailRedirectTo: SITE_URL,
      },
    });
    if (error) throw new Error(mapAuthError(error));
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    try {
      await disablePush();
    } catch {
      // Abmelden soll auch klappen, wenn Push nicht verfügbar ist.
    }
    try {
      await unregisterNativePush();
    } catch {
      // Native Brücke ist optional.
    }
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(mapAuthError(error));
    setSession(null);
    setProfile(null);
  }, []);

  const updateProfile = useCallback(
    async (patch: ProfilePatch) => {
      if (!supabase || !userId) throw new Error('Nicht angemeldet.');
      const payload: Record<string, unknown> = {};
      if (patch.display_name !== undefined) {
        const cleanName = patch.display_name.trim().replace(/\s+/g, ' ').slice(0, 60);
        if (!cleanName) throw new Error('Bitte gib einen Anzeigenamen ein.');
        payload.display_name = cleanName;
      }
      if (patch.about !== undefined) {
        payload.about = patch.about.trim().slice(0, 160);
      }
      if (patch.avatar_url !== undefined) {
        const cleanUrl = (patch.avatar_url || '').trim().slice(0, 500);
        if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
          throw new Error('Die Avatar-URL muss mit http:// oder https:// beginnen.');
        }
        payload.avatar_url = cleanUrl || null;
      }
      if (Object.keys(payload).length === 0) return;

      const { data, error } = await supabase
        .from('profiles')
        .update(payload)
        .eq('id', userId)
        .select(PROFILE_COLUMNS)
        .single();
      if (error) throw new Error(mapDataError(error, 'Profil konnte nicht gespeichert werden.'));
      setProfile(normalizeProfileRow(data));
    },
    [userId]
  );

  const updateUsername = useCallback(
    async (username: string) => {
      if (!supabase || !userId) throw new Error('Nicht angemeldet.');
      const clean = username.trim().toLowerCase();
      if (!USERNAME_PATTERN.test(clean)) {
        throw new Error(
          'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.'
        );
      }
      const { data, error } = await supabase.rpc('update_my_username', { p_username: clean });
      if (error) throw new Error(mapDataError(error, 'Benutzername konnte nicht gespeichert werden.'));
      const row = normalizeProfileRow(data);
      if (row) setProfile(row);
    },
    [userId]
  );

  const setAccountMode = useCallback(
    async (mode: AccountMode) => {
      if (!supabase || !userId) throw new Error('Nicht angemeldet.');
      const { data, error } = await supabase.rpc('set_account_mode', { p_mode: mode });
      if (error) throw new Error(mapDataError(error, 'Bereich konnte nicht gespeichert werden.'));
      const row = normalizeProfileRow(data);
      if (row) setProfile(row);
    },
    [userId]
  );

  const requestPasswordReset = useCallback(async (email: string) => {
    if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: SITE_URL,
    });
    if (error) throw new Error(mapAuthError(error));
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfile();
  }, [loadProfile]);

  const status: AuthStatus = !isSupabaseConfigured
    ? 'unconfigured'
    : !authReady
      ? 'loading'
      : session
        ? 'authenticated'
        : 'anonymous';

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      configError: isSupabaseConfigured
        ? null
        : 'VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY sind nicht gesetzt.',
      session,
      user: session?.user ?? null,
      profile,
      profileLoading,
      profileError,
      signIn,
      signUp,
      resetPasswordWithCode,
      setRecoveryCode,
      resendConfirmation,
      signOut,
      updateProfile,
      updateUsername,
      setAccountMode,
      refreshProfile,
      requestPasswordReset,
    }),
    [
      status,
      session,
      profile,
      profileLoading,
      profileError,
      signIn,
      signUp,
      resetPasswordWithCode,
      setRecoveryCode,
      resendConfirmation,
      signOut,
      updateProfile,
      updateUsername,
      setAccountMode,
      refreshProfile,
      requestPasswordReset,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth muss innerhalb von AuthProvider verwendet werden.');
  }
  return context;
}
