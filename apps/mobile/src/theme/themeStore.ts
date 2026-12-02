import type { ThemePreference } from '@tracci/design-tokens';
import type { AsyncKeyValueDriver } from '../storage/goalRepository.ts';

export const GLOBAL_THEME_STORAGE_KEY = 'tracci.theme.preference.v1';

/** Default theme for first-time installations before a user chooses Light, Dark, or System. */
export const DEFAULT_THEME_PREFERENCE: ThemePreference = 'light';

export function scopedThemeStorageKey(scopeId: string | null | undefined): string {
  if (!scopeId) {
    return GLOBAL_THEME_STORAGE_KEY;
  }
  return `${GLOBAL_THEME_STORAGE_KEY}.user.${scopeId}`;
}

export function normalizeThemePreference(raw: unknown): ThemePreference | null {
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return null;
}

export async function readPersistedThemePreference(
  driver: AsyncKeyValueDriver | null,
  scopeId?: string | null,
): Promise<ThemePreference | null> {
  if (!driver) {
    return null;
  }
  const key = scopedThemeStorageKey(scopeId);
  try {
    const raw = await Promise.resolve(driver.getItem(key));
    const parsed = normalizeThemePreference(raw);
    if (parsed) {
      return parsed;
    }
    if (scopeId) {
      const globalRaw = await Promise.resolve(driver.getItem(GLOBAL_THEME_STORAGE_KEY));
      return normalizeThemePreference(globalRaw);
    }
    return null;
  } catch {
    return null;
  }
}

export async function writePersistedThemePreference(
  driver: AsyncKeyValueDriver | null,
  preference: ThemePreference,
  scopeId?: string | null,
): Promise<void> {
  if (!driver) {
    return;
  }
  await Promise.resolve(driver.setItem(GLOBAL_THEME_STORAGE_KEY, preference));
  if (scopeId) {
    await Promise.resolve(driver.setItem(scopedThemeStorageKey(scopeId), preference));
  }
}

/** Resolves initial theme preference, falling back to Light on fresh installs while preserving saved choices. */
export async function resolveInitialThemePreference(
  driver: AsyncKeyValueDriver | null,
  scopeId?: string | null,
): Promise<ThemePreference> {
  return (await readPersistedThemePreference(driver, scopeId)) ?? DEFAULT_THEME_PREFERENCE;
}
