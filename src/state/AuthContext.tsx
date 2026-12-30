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
import { clearInvitedBy, getInvitedBy } from '../lib/referral';
import { isAccountMode, type AccountMode } from '../lib/modes';
import { disablePush, unregisterNativePush } from '../lib/push';
import { AUTH_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, withTimeout } from '../lib/async';
import { clearClientCaches } from '../lib/safeStorage';
import {
  DISPLAY_NAME_MAX,
  clampCodePoints,
  deriveFallbackDisplayName,
  isValidEmail,
  isValidUsername,
  sanitizeAbout,
  sanitizeDisplayName,
  sanitizeUsername,
  validatePassword,
  validateRecoveryCode,
} from '../lib/validation';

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
    recoveryCode: string,
    accountMode: AccountMode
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

const AuthContext = createContext<AuthContextValue | null>(null);

function normalizeProfileRow(data: unknown): Profile | null {
  if (!data) return null;
  const row = (Array.isArray(data) ? data[0] : data) as Partial<Profile> | null;
  if (!row || !row.id) return null;
  return {
    id: String(row.id),
    username: String(row.username || ''),
    account_mode: isAccountMode(row.account_mode) ? row.account_mode : null,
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

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'SIGNED_OUT' || !nextSession) {
        clearClientCaches();
      }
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
        const { data, error } = await withTimeout(
          supabase
            .from('profiles')
            .select(PROFILE_COLUMNS)
            .eq('id', userId)
            .maybeSingle(),
          DEFAULT_TIMEOUT_MS
        );
        if (error) throw error;

        let row = normalizeProfileRow(data);
        if (!row) {
          // Metadaten (z. B. Apple-Name) vor E-Mail nutzen; private Relay-Adressen
          // werden nie als Anzeigename verwendet.
          const fallbackName = deriveFallbackDisplayName({
            metadata: (session?.user?.user_metadata ?? null) as Record<string, unknown> | null,
            email: userEmail,
            username: userMetaUsername,
          });
          const { data: ensured, error: ensureError } = await withTimeout(
            supabase.rpc('ensure_profile', {
              p_display_name: fallbackName,
              p_username: userMetaUsername || null,
            }),
            DEFAULT_TIMEOUT_MS
          );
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
    [userId, userEmail, userMetaName, userMetaUsername, session?.user?.user_metadata]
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
    if (!clean) throw new Error('Bitte gib deinen Benutzernamen ein.');
    if (!password) throw new Error('Bitte gib dein Passwort ein.');
    if (clean.includes('@') && !isValidEmail(clean)) {
      throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');
    }
    let email = clean;
    if (!clean.includes('@')) {
      const { data, error: lookupError } = await withTimeout(
        supabase.rpc('sy_login_username', {
          p_username: clean.replace(/^@+/, ''),
          p_password: password,
        }),
        AUTH_TIMEOUT_MS
      );
      if (lookupError) throw new Error(mapDataError(lookupError, 'Anmeldung fehlgeschlagen.'));
      const resolved = typeof data === 'string' ? data.trim() : '';
      if (!resolved) {
        throw new Error('Benutzername oder Passwort ist falsch.');
      }
      email = resolved.toLowerCase();
    }
    const { data, error } = await withTimeout(
      supabase.auth.signInWithPassword({
        email,
        password,
      }),
      AUTH_TIMEOUT_MS
    );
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
      recoveryCode: string,
      accountMode: AccountMode
    ): Promise<SignUpResult> => {
      if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
      const cleanUsername = sanitizeUsername(username);
      const cleanName = sanitizeDisplayName(displayName) || cleanUsername;
      const cleanRecoveryCode = recoveryCode.trim().toUpperCase();
      const passwordError = validatePassword(password);
      if (passwordError) throw new Error(passwordError);
      if (!isValidUsername(cleanUsername)) {
        throw new Error(
          'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.'
        );
      }
      const recoveryError = validateRecoveryCode(cleanRecoveryCode);
      if (recoveryError) throw new Error(recoveryError);
      // Ohne E-Mail: interne Adresse aus dem eindeutigen Benutzernamen.
      const cleanEmail = email.trim().toLowerCase();
      if (cleanEmail && !isValidEmail(cleanEmail)) {
        throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');
      }
      const signupEmail = cleanEmail || `${cleanUsername}@users.staryak.chat`;
      const { data, error } = await withTimeout(
        supabase.auth.signUp({
          email: signupEmail,
          password,
          options: {
            data: {
              display_name: cleanName.slice(0, DISPLAY_NAME_MAX),
              username: cleanUsername,
              account_mode: accountMode,
              invited_by: getInvitedBy() ?? undefined,
            },
            emailRedirectTo: SITE_URL,
          },
        }),
        AUTH_TIMEOUT_MS
      );
      if (error) throw new Error(mapAuthError(error));
      clearInvitedBy();
      if (data.session) {
        const { error: codeError } = await withTimeout(
          supabase.rpc('sy_set_recovery_code', {
            p_code: cleanRecoveryCode,
          }),
          AUTH_TIMEOUT_MS
        );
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
    const recoveryError = validateRecoveryCode(clean);
    if (recoveryError) throw new Error(recoveryError);
    const { data, error } = await withTimeout(
      supabase.rpc('sy_set_recovery_code', { p_code: clean }),
      DEFAULT_TIMEOUT_MS
    );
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
      const passwordError = validatePassword(newPassword);
      if (passwordError) throw new Error(passwordError);
      const cleanUsername = sanitizeUsername(username);
      if (!cleanUsername) throw new Error('Bitte gib deinen Benutzernamen ein.');
      const recoveryError = validateRecoveryCode(code);
      if (recoveryError) throw new Error(recoveryError);
      const { data, error } = await withTimeout(
        supabase.rpc('sy_reset_password_with_code', {
          p_username: cleanUsername,
          p_code: code.trim().toUpperCase(),
          p_new_password: newPassword,
        }),
        AUTH_TIMEOUT_MS
      );
      if (error) throw new Error(mapDataError(error, 'Passwort konnte nicht zurückgesetzt werden.'));
      if (data !== true) throw new Error('Passwort konnte nicht zurückgesetzt werden.');
    },
    []
  );

  const resendConfirmation = useCallback(async (email: string) => {
    if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) throw new Error('Bitte gib zuerst deine E-Mail-Adresse ein.');
    if (!isValidEmail(cleanEmail)) throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');
    const { error } = await withTimeout(
      supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: {
          emailRedirectTo: SITE_URL,
        },
      }),
      AUTH_TIMEOUT_MS
    );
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
    const { error } = await withTimeout(supabase.auth.signOut(), AUTH_TIMEOUT_MS);
    if (error) throw new Error(mapAuthError(error));
    clearClientCaches();
    setSession(null);
    setProfile(null);
  }, []);

  const updateProfile = useCallback(
    async (patch: ProfilePatch) => {
      if (!supabase || !userId) throw new Error('Nicht angemeldet.');
      const payload: Record<string, unknown> = {};
      if (patch.display_name !== undefined) {
        const cleanName = sanitizeDisplayName(patch.display_name);
        if (!cleanName) throw new Error('Bitte gib einen Anzeigenamen ein.');
        payload.display_name = cleanName;
      }
      if (patch.about !== undefined) {
        payload.about = sanitizeAbout(patch.about);
      }
      if (patch.avatar_url !== undefined) {
        const cleanUrl = clampCodePoints((patch.avatar_url || '').trim(), 500);
        if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
          throw new Error('Die Avatar-URL muss mit http:// oder https:// beginnen.');
        }
        payload.avatar_url = cleanUrl || null;
      }
      if (Object.keys(payload).length === 0) return;

      const { data, error } = await withTimeout(
        supabase
          .from('profiles')
          .update(payload)
          .eq('id', userId)
          .select(PROFILE_COLUMNS)
          .single(),
        DEFAULT_TIMEOUT_MS
      );
      if (error) throw new Error(mapDataError(error, 'Profil konnte nicht gespeichert werden.'));
      setProfile(normalizeProfileRow(data));
    },
    [userId]
  );

  const updateUsername = useCallback(
    async (username: string) => {
      if (!supabase || !userId) throw new Error('Nicht angemeldet.');
      const clean = sanitizeUsername(username);
      if (!isValidUsername(clean)) {
        throw new Error(
          'Der Benutzername muss 3 bis 20 Zeichen haben und darf nur Kleinbuchstaben, Zahlen und _ enthalten.'
        );
      }
      const { data, error } = await withTimeout(
        supabase.rpc('update_my_username', { p_username: clean }),
        DEFAULT_TIMEOUT_MS
      );
      if (error) throw new Error(mapDataError(error, 'Benutzername konnte nicht gespeichert werden.'));
      const row = normalizeProfileRow(data);
      if (row) setProfile(row);
    },
    [userId]
  );

  const setAccountMode = useCallback(
    async (mode: AccountMode) => {
      if (!supabase || !userId) throw new Error('Nicht angemeldet.');
      const { data, error } = await withTimeout(
        supabase.rpc('set_account_mode', { p_mode: mode }),
        DEFAULT_TIMEOUT_MS
      );
      if (error) throw new Error(mapDataError(error, 'Bereich konnte nicht gespeichert werden.'));
      const row = normalizeProfileRow(data);
      if (row) setProfile(row);
    },
    [userId]
  );

  const requestPasswordReset = useCallback(async (email: string) => {
    if (!supabase) throw new Error('Supabase ist nicht konfiguriert.');
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) throw new Error('Bitte gib deine E-Mail-Adresse ein.');
    if (!isValidEmail(cleanEmail)) throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');
    const { error } = await withTimeout(
      supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: SITE_URL,
      }),
      AUTH_TIMEOUT_MS
    );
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
