import {
  type ThemeMode,
  type ThemePreference,
  type TracciCanvasTokens,
  type TracciColors,
  type GoalStatusToken,
  getThemeTokens,
  resolveThemeMode,
} from '@tracci/design-tokens';
import type { GoalNodeStatus } from '@tracci/shared-types';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform, useColorScheme } from 'react-native';
import { useAuthOptional } from '../auth/AuthContext.tsx';
import { type AsyncKeyValueDriver, getSafeWebLocalStorage } from '../storage/goalRepository.ts';
import { createPlatformKeyValueDriver } from '../storage/userScopedDrivers.ts';
import {
  DEFAULT_THEME_PREFERENCE,
  GLOBAL_THEME_STORAGE_KEY,
  normalizeThemePreference,
  resolveInitialThemePreference,
  writePersistedThemePreference,
} from './themeStore.ts';

export interface AppThemeContextValue {
  preference: ThemePreference;
  mode: ThemeMode;
  colors: TracciColors;
  statusTokens: Readonly<Record<GoalNodeStatus, GoalStatusToken>>;
  canvasTokens: TracciCanvasTokens;
  setThemePreference(next: ThemePreference): Promise<void>;
}

const DEFAULT_THEME_VALUE: AppThemeContextValue = {
  preference: DEFAULT_THEME_PREFERENCE,
  ...getThemeTokens('light'),
  setThemePreference: async () => {},
};

const ThemeContext = createContext<AppThemeContextValue | null>(null);

function readInitialSyncPreference(): ThemePreference {
  if (Platform.OS === 'web') {
    const ls = getSafeWebLocalStorage();
    const raw = ls?.getItem(GLOBAL_THEME_STORAGE_KEY);
    return normalizeThemePreference(raw) ?? DEFAULT_THEME_PREFERENCE;
  }
  return DEFAULT_THEME_PREFERENCE;
}

export interface ThemeProviderProps {
  children: React.ReactNode;
  driver?: AsyncKeyValueDriver | null;
}

/** Provides persistent Light / Dark / System theme state across restarts and sessions. */
export function ThemeProvider({ children, driver: providedDriver }: ThemeProviderProps) {
  const systemScheme = useColorScheme();
  const auth = useAuthOptional();
  const sessionUserId = auth?.status === 'authenticated' ? auth.session?.userId ?? null : null;
  const apiClient = auth?.apiClient ?? null;
  const apiConfigured = auth?.apiConfigured ?? false;
  const getValidAccessToken = auth?.getValidAccessToken ?? null;

  const kvDriver = useMemo(
    () => (providedDriver !== undefined ? providedDriver : createPlatformKeyValueDriver()),
    [providedDriver],
  );

  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    readInitialSyncPreference(),
  );
  const manualOverrideSeqRef = useRef(0);

  useEffect(() => {
    let active = true;
    const seqAtStart = manualOverrideSeqRef.current;

    void (async () => {
      const initialPref = await resolveInitialThemePreference(kvDriver, sessionUserId);
      if (active && manualOverrideSeqRef.current === seqAtStart) {
        setPreferenceState(initialPref);
      }

      if (!sessionUserId || !apiClient || !apiConfigured || !getValidAccessToken) {
        return;
      }
      const token = await getValidAccessToken();
      if (!token || !active) {
        return;
      }
      const profileRes = await apiClient.getProfile(token);
      if (
        active &&
        profileRes.ok &&
        manualOverrideSeqRef.current === seqAtStart
      ) {
        const remotePref = normalizeThemePreference(profileRes.data.themePreference);
        if (remotePref) {
          setPreferenceState(remotePref);
          await writePersistedThemePreference(kvDriver, remotePref, sessionUserId);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [kvDriver, sessionUserId, apiClient, apiConfigured, getValidAccessToken]);

  const setThemePreference = useCallback(
    async (next: ThemePreference) => {
      manualOverrideSeqRef.current += 1;
      setPreferenceState(next);
      await writePersistedThemePreference(kvDriver, next, sessionUserId);

      if (sessionUserId && apiClient && apiConfigured && getValidAccessToken) {
        const token = await getValidAccessToken();
        if (token) {
          await apiClient.updateProfile(token, { themePreference: next });
        }
      }
    },
    [kvDriver, sessionUserId, apiClient, apiConfigured, getValidAccessToken],
  );

  const mode = resolveThemeMode(preference, systemScheme);

  const value = useMemo<AppThemeContextValue>(() => {
    const tokens = getThemeTokens(mode);
    return {
      preference,
      mode: tokens.mode,
      colors: tokens.colors,
      statusTokens: tokens.statusTokens,
      canvasTokens: tokens.canvasTokens,
      setThemePreference,
    };
  }, [preference, mode, setThemePreference]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Returns active theme tokens (`colors`, `statusTokens`, `canvasTokens`) and preference setter. */
export function useAppTheme(): AppThemeContextValue {
  return useContext(ThemeContext) ?? DEFAULT_THEME_VALUE;
}
