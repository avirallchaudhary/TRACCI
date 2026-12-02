import * as Linking from 'expo-linking';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import {
  type TracciApiClient,
  createTracciApiClient,
} from '../api/tracciApiClient.ts';
import { getMobilePublicEnv, isCloudApiConfigured, isSupabaseAuthConfigured } from '../config/env.ts';
import {
  type AuthSession,
  type SessionStorageDriver,
  clearPersistedSession,
  createDefaultSessionStorageDriver,
  readOfflineGuestMode,
  readPersistedSession,
  writeOfflineGuestMode,
  writePersistedSession,
} from './sessionStorage.ts';

import {
  type AuthResult,
  type SignUpOutcome,
  type SupabaseAuthClient,
  createSupabaseAuthClient,
  parseAuthCallbackTokens,
} from './supabaseAuthClient.ts';

function buildAuthRedirectUrl(routeName: 'login' | 'reset-password'): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/${routeName}`;
  }
  return Linking.createURL(routeName);
}

export type AuthStatus =
  | 'loading'
  | 'unauthenticated'
  | 'authenticated'
  | 'local_guest';

export interface AuthState {
  status: AuthStatus;
  session: AuthSession | null;
  sessionExpiredMessage: string | null;
  recoveryAccessToken: string | null;
  authConfigured: boolean;
  apiConfigured: boolean;
}

export interface AuthContextValue extends AuthState {
  authClient: SupabaseAuthClient;
  apiClient: TracciApiClient;
  signUp(input: {
    email: string;
    password: string;
    displayName?: string;
  }): Promise<AuthResult<SignUpOutcome>>;
  signIn(input: { email: string; password: string }): Promise<AuthResult<AuthSession>>;
  signOut(): Promise<void>;
  enterLocalOfflineMode(): void;
  sendPasswordReset(email: string): Promise<AuthResult<void>>;
  completePasswordReset(newPassword: string): Promise<AuthResult<void>>;
  clearRecoveryToken(): void;
  markSessionExpired(reason?: string): Promise<void>;
  deleteAccount(confirmation: string): Promise<{ ok: true } | { ok: false; message: string }>;
  getValidAccessToken(): Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: React.ReactNode;
  authClient?: SupabaseAuthClient;
  apiClient?: TracciApiClient;
  sessionDriver?: SessionStorageDriver;
}

export function AuthProvider({
  children,
  authClient: providedAuthClient,
  apiClient: providedApiClient,
  sessionDriver: providedSessionDriver,
}: AuthProviderProps) {
  const publicEnv = useMemo(() => getMobilePublicEnv(), []);
  const sessionDriver = useMemo(
    () => providedSessionDriver ?? createDefaultSessionStorageDriver(),
    [providedSessionDriver],
  );
  const authClient = useMemo(
    () =>
      providedAuthClient ??
      createSupabaseAuthClient({
        supabaseUrl: publicEnv.supabaseUrl,
        supabaseAnonKey: publicEnv.supabaseAnonKey,
      }),
    [providedAuthClient, publicEnv.supabaseUrl, publicEnv.supabaseAnonKey],
  );

  const [state, setState] = useState<AuthState>(() => ({
    status: 'loading',
    session: null,
    sessionExpiredMessage: null,
    recoveryAccessToken: null,
    authConfigured: isSupabaseAuthConfigured(publicEnv),
    apiConfigured: isCloudApiConfigured(publicEnv),
  }));

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const refreshPromiseRef = useRef<Promise<string | null> | null>(null);

  const markSessionExpired = useCallback(
    async (reason?: string) => {
      await clearPersistedSession(sessionDriver);
      await writeOfflineGuestMode(sessionDriver, false);
      setState((prev) => ({
        ...prev,
        status: 'unauthenticated',
        session: null,
        sessionExpiredMessage:
          reason ?? 'Your session expired. Sign in again to resume cloud sync (local changes are preserved).',
      }));
    },
    [sessionDriver],
  );

  const apiClient = useMemo(
    () =>
      providedApiClient ??
      createTracciApiClient({
        baseUrl: publicEnv.apiBaseUrl,
        onUnauthorized: () => {
          void markSessionExpired();
        },
      }),
    [providedApiClient, publicEnv.apiBaseUrl, markSessionExpired],
  );

  // Restore session on boot & listen for password recovery deep links
  useEffect(() => {
    let active = true;

    const restore = async () => {
      const saved = await readPersistedSession(sessionDriver);
      if (!active) return;

      if (!saved) {
        const offlineGuestEnabled = await readOfflineGuestMode(sessionDriver);
        if (!active) return;
        setState((prev) => ({
          ...prev,
          status: offlineGuestEnabled ? 'local_guest' : 'unauthenticated',
          session: null,
          authConfigured: authClient.isConfigured(),
          apiConfigured: apiClient.isConfigured(),
        }));
        return;
      }

      if (saved.expiresAt <= Date.now() + 60_000 && authClient.isConfigured()) {
        if (!saved.refreshToken) {
          await clearPersistedSession(sessionDriver);
          await writeOfflineGuestMode(sessionDriver, false);
          if (!active) return;
          setState((prev) => ({
            ...prev,
            status: 'unauthenticated',
            session: null,
            sessionExpiredMessage: 'Session expired. Please sign in again.',
            authConfigured: authClient.isConfigured(),
            apiConfigured: apiClient.isConfigured(),
          }));
          return;
        }
        const refreshed = await authClient.refreshSession(saved.refreshToken);
        if (!active) return;
        if (!refreshed.ok) {
          if (refreshed.error.code === 'NETWORK_ERROR') {
            // Allow offline access to scoped cached workspace when network is temporarily unavailable.
            setState((prev) => ({
              ...prev,
              status: 'authenticated',
              session: saved,
              authConfigured: authClient.isConfigured(),
              apiConfigured: apiClient.isConfigured(),
            }));
            return;
          }
          await clearPersistedSession(sessionDriver);
          await writeOfflineGuestMode(sessionDriver, false);
          if (!active) return;
          setState((prev) => ({
            ...prev,
            status: 'unauthenticated',
            session: null,
            sessionExpiredMessage: refreshed.error.message,
            authConfigured: authClient.isConfigured(),
            apiConfigured: apiClient.isConfigured(),
          }));
          return;
        }
        await writePersistedSession(sessionDriver, refreshed.data);
        if (!active) return;
        setState((prev) => ({
          ...prev,
          status: 'authenticated',
          session: refreshed.data,
          sessionExpiredMessage: null,
          authConfigured: authClient.isConfigured(),
          apiConfigured: apiClient.isConfigured(),
        }));
        return;
      }

      setState((prev) => ({
        ...prev,
        status: 'authenticated',
        session: saved,
        authConfigured: authClient.isConfigured(),
        apiConfigured: apiClient.isConfigured(),
      }));
    };

    void restore();

    const handleUrl = async (url: string | null) => {
      if (!url || !active) return;
      const parsed = parseAuthCallbackTokens(url);
      if (parsed.type === 'recovery' && parsed.accessToken) {
        setState((prev) => ({
          ...prev,
          recoveryAccessToken: parsed.accessToken,
          sessionExpiredMessage: null,
        }));
        return;
      }

      if (
        (parsed.type === 'signup' || parsed.type === 'email' || parsed.type === 'magiclink') &&
        parsed.accessToken
      ) {
        const userRes = await authClient.getUser(parsed.accessToken);
        if (!active) return;
        if (userRes.ok) {
          const confirmedSession: AuthSession = {
            accessToken: parsed.accessToken,
            refreshToken: parsed.refreshToken ?? '',
            expiresAt: Date.now() + (parsed.expiresIn ?? 3600) * 1000,
            userId: userRes.data.userId,
            email: userRes.data.email,
            ...(userRes.data.displayName ? { displayName: userRes.data.displayName } : {}),
          };
          await writePersistedSession(sessionDriver, confirmedSession);
          await writeOfflineGuestMode(sessionDriver, false);
          if (!active) return;
          setState((prev) => ({
            ...prev,
            status: 'authenticated',
            session: confirmedSession,
            sessionExpiredMessage: null,
          }));
          return;
        }
      }

      if (parsed.errorDescription || parsed.error) {
        setState((prev) => ({
          ...prev,
          sessionExpiredMessage:
            parsed.errorDescription ?? 'Authentication link is invalid or expired. Please request a new one.',
        }));
      }
    };

    void Linking.getInitialURL()
      .then((initialUrl) => void handleUrl(initialUrl))
      .catch(() => undefined);
    const sub = Linking.addEventListener('url', (event) => {
      void handleUrl(event.url);
    });

    return () => {
      active = false;
      sub.remove();
    };
  }, [authClient, apiClient, sessionDriver]);

  const signUp: AuthContextValue['signUp'] = useCallback(
    async (input) => {
      const res = await authClient.signUp({
        ...input,
        emailRedirectTo: buildAuthRedirectUrl('login'),
      });
      if (res.ok && res.data.session) {
        await writePersistedSession(sessionDriver, res.data.session);
        await writeOfflineGuestMode(sessionDriver, false);
        setState((prev) => ({
          ...prev,
          status: 'authenticated',
          session: res.data.session,
          sessionExpiredMessage: null,
        }));
      }
      return res;
    },
    [authClient, sessionDriver],
  );

  const signIn: AuthContextValue['signIn'] = useCallback(
    async (input) => {
      const res = await authClient.signInWithPassword(input);
      if (res.ok) {
        await writePersistedSession(sessionDriver, res.data);
        await writeOfflineGuestMode(sessionDriver, false);
        setState((prev) => ({
          ...prev,
          status: 'authenticated',
          session: res.data,
          sessionExpiredMessage: null,
        }));
      }
      return res;
    },
    [authClient, sessionDriver],
  );

  const signOut = useCallback(async () => {
    const token = stateRef.current.session?.accessToken ?? null;
    await clearPersistedSession(sessionDriver);
    await writeOfflineGuestMode(sessionDriver, false);
    setState((prev) => ({
      ...prev,
      status: 'unauthenticated',
      session: null,
      sessionExpiredMessage: null,
      recoveryAccessToken: null,
    }));
    if (token && authClient.isConfigured()) {
      void authClient.signOut(token);
    }
  }, [authClient, sessionDriver]);

  const enterLocalOfflineMode = useCallback(() => {
    void writeOfflineGuestMode(sessionDriver, true).catch(() => undefined);
    setState((prev) => ({
      ...prev,
      status: 'local_guest',
      session: null,
      sessionExpiredMessage: null,
    }));
  }, [sessionDriver]);

  const sendPasswordReset = useCallback(
    async (email: string) => {
      return authClient.sendPasswordResetEmail({
        email,
        redirectTo: buildAuthRedirectUrl('reset-password'),
      });
    },
    [authClient],
  );

  const completePasswordReset = useCallback(
    async (newPassword: string): Promise<AuthResult<void>> => {
      const token = stateRef.current.recoveryAccessToken;
      if (!token) {
        return {
          ok: false,
          error: {
            code: 'TOKEN_EXPIRED',
            message: 'Password reset token is missing or expired. Request a new reset email.',
          },
        };
      }
      const res = await authClient.updatePassword(token, newPassword);
      if (res.ok) {
        setState((prev) => ({ ...prev, recoveryAccessToken: null }));
      }
      return res;
    },
    [authClient],
  );

  const clearRecoveryToken = useCallback(() => {
    setState((prev) => ({ ...prev, recoveryAccessToken: null }));
  }, []);

  const getValidAccessToken = useCallback(async (): Promise<string | null> => {
    const current = stateRef.current.session;
    if (!current) return null;
    if (current.expiresAt > Date.now() + 60_000) {
      return current.accessToken;
    }
    if (!authClient.isConfigured() || !current.refreshToken) {
      return current.accessToken;
    }
    if (!refreshPromiseRef.current) {
      refreshPromiseRef.current = (async () => {
        try {
          const res = await authClient.refreshSession(current.refreshToken);
          if (!res.ok) {
            if (res.error.code !== 'NETWORK_ERROR') {
              await markSessionExpired(res.error.message);
              return null;
            }
            return current.accessToken;
          }
          await writePersistedSession(sessionDriver, res.data);
          setState((prev) => ({
            ...prev,
            status: 'authenticated',
            session: res.data,
            sessionExpiredMessage: null,
          }));
          return res.data.accessToken;
        } finally {
          refreshPromiseRef.current = null;
        }
      })();
    }
    return refreshPromiseRef.current;
  }, [authClient, markSessionExpired, sessionDriver]);

  const deleteAccount = useCallback(
    async (confirmation: string): Promise<{ ok: true } | { ok: false; message: string }> => {
      const token = await getValidAccessToken();
      if (!token) {
        return { ok: false, message: 'You must be signed in with a valid session to delete your account.' };
      }
      const res = await apiClient.deleteAccount(token, confirmation);
      if (!res.ok) {
        return { ok: false, message: res.error.message };
      }
      await clearPersistedSession(sessionDriver);
      await writeOfflineGuestMode(sessionDriver, false);
      setState((prev) => ({
        ...prev,
        status: 'unauthenticated',
        session: null,
        sessionExpiredMessage: null,
        recoveryAccessToken: null,
      }));
      return { ok: true };
    },
    [apiClient, getValidAccessToken, sessionDriver],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      ...state,
      authClient,
      apiClient,
      signUp,
      signIn,
      signOut,
      enterLocalOfflineMode,
      sendPasswordReset,
      completePasswordReset,
      clearRecoveryToken,
      markSessionExpired,
      deleteAccount,
      getValidAccessToken,
    }),
    [
      state,
      authClient,
      apiClient,
      signUp,
      signIn,
      signOut,
      enterLocalOfflineMode,
      sendPasswordReset,
      completePasswordReset,
      clearRecoveryToken,
      markSessionExpired,
      deleteAccount,
      getValidAccessToken,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider.');
  }
  return ctx;
}

export function useAuthOptional(): AuthContextValue | null {
  return useContext(AuthContext);
}
