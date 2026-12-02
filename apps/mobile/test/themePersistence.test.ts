import assert from 'node:assert/strict';
import test from 'node:test';
import {
  darkCanvasTokens,
  darkColors,
  darkStatusTokens,
  getThemeTokens,
  lightCanvasTokens,
  lightColors,
  lightStatusTokens,
  resolveThemeMode,
} from '@tracci/design-tokens';
import type { GoalNodeStatus } from '@tracci/shared-types';
import { createTracciApiClient } from '../src/api/tracciApiClient.ts';
import type { AsyncKeyValueDriver } from '../src/storage/goalRepository.ts';
import {
  DEFAULT_THEME_PREFERENCE,
  GLOBAL_THEME_STORAGE_KEY,
  normalizeThemePreference,
  readPersistedThemePreference,
  resolveInitialThemePreference,
  scopedThemeStorageKey,
  writePersistedThemePreference,
} from '../src/theme/themeStore.ts';

function createKvMapDriver(backing = new Map<string, string>()): AsyncKeyValueDriver {
  return {
    getItem: (key) => backing.get(key) ?? null,
    setItem: (key, value) => {
      backing.set(key, value);
    },
    removeItem: (key) => {
      backing.delete(key);
    },
  };
}

test('design-tokens provide complete distinct Light and Dark palettes across all statuses', () => {
  const statuses: readonly GoalNodeStatus[] = [
    'locked',
    'available',
    'in_progress',
    'submitted',
    'approved',
    'rejected',
    'completed',
  ];

  assert.notEqual(lightColors.background, darkColors.background);
  assert.notEqual(lightColors.surface, darkColors.surface);
  assert.notEqual(lightColors.text, darkColors.text);
  assert.equal(lightColors.textOnPrimary, '#FFFFFF');
  assert.equal(darkColors.textOnPrimary, '#FFFFFF');

  for (const status of statuses) {
    const light = lightStatusTokens[status];
    const dark = darkStatusTokens[status];
    assert.ok(light.label.length > 0);
    assert.ok(light.badgeBackground.length > 0 && light.badgeText.length > 0);
    assert.ok(dark.badgeBackground.length > 0 && dark.badgeText.length > 0);
    assert.notEqual(light.surface, dark.surface);
    assert.notEqual(light.badgeText, dark.badgeText);
  }

  assert.notEqual(lightCanvasTokens.progressTrack, darkCanvasTokens.progressTrack);
  assert.equal(getThemeTokens('light').colors.background, lightColors.background);
  assert.equal(getThemeTokens('dark').colors.background, darkColors.background);
});

test('resolveThemeMode honors Light, Dark, and System OS preferences accurately', () => {
  assert.equal(resolveThemeMode('light', 'dark'), 'light');
  assert.equal(resolveThemeMode('dark', 'light'), 'dark');
  assert.equal(resolveThemeMode('system', 'light'), 'light');
  assert.equal(resolveThemeMode('system', 'dark'), 'dark');
  assert.equal(resolveThemeMode('system', null), 'dark');
  assert.equal(resolveThemeMode('system', undefined), 'dark');
});

test('theme preference persists across restarts, validates input safely, and scopes per user', async () => {
  const backing = new Map<string, string>();
  const driverSession1 = createKvMapDriver(backing);

  await writePersistedThemePreference(driverSession1, 'light', 'user-alpha');
  await writePersistedThemePreference(driverSession1, 'dark', 'user-beta');

  // Simulated app restart with a fresh driver backed by the same persisted storage
  const driverRestarted = createKvMapDriver(backing);
  assert.equal(await readPersistedThemePreference(driverRestarted, 'user-alpha'), 'light');
  assert.equal(await readPersistedThemePreference(driverRestarted, 'user-beta'), 'dark');

  // Corrupt or unsupported values are ignored safely without throwing
  backing.set(scopedThemeStorageKey('user-corrupt'), 'neon-rainbow');
  assert.equal(normalizeThemePreference('neon-rainbow'), null);
  assert.equal(normalizeThemePreference('system'), 'system');
  // Falls back cleanly to last valid global preference when user-specific key is invalid
  assert.equal(await readPersistedThemePreference(driverRestarted, 'user-corrupt'), 'dark');

  // Signed-out global read persists explicitly selected mode
  await writePersistedThemePreference(driverRestarted, 'system');
  assert.equal(await readPersistedThemePreference(driverRestarted), 'system');
});

test('TracciApiClient supports light, dark, and system profile themePreference synchronization', async () => {
  let savedTheme: 'light' | 'dark' | 'system' = 'system';
  const client = createTracciApiClient({
    baseUrl: 'https://api.tracci.test',
    fetchImpl: async (_input, init) => {
      if (init?.method === 'PATCH' && typeof init.body === 'string') {
        const parsed = JSON.parse(init.body) as { themePreference?: 'light' | 'dark' | 'system' };
        if (parsed.themePreference) {
          savedTheme = parsed.themePreference;
        }
      }
      return new Response(
        JSON.stringify({
          userId: 'user-1',
          email: 'user@example.com',
          displayName: 'Alex',
          onboardingCompleted: true,
          themePreference: savedTheme,
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
  });

  const updated = await client.updateProfile('tok', { themePreference: 'light' });
  assert.equal(updated.ok, true);
  if (updated.ok) {
    assert.equal(updated.data.themePreference, 'light');
  }

  const fetched = await client.getProfile('tok');
  assert.equal(fetched.ok, true);
  if (fetched.ok) {
    assert.equal(fetched.data.themePreference, 'light');
  }
});

test('fresh install defaults to Light theme while existing Dark and System users keep their saved choice', async () => {
  assert.equal(DEFAULT_THEME_PREFERENCE, 'light');

  // Fresh install with empty or unavailable storage defaults to Light even when OS is dark
  const emptyDriver = createKvMapDriver();
  const freshPref = await resolveInitialThemePreference(emptyDriver);
  assert.equal(freshPref, 'light');
  assert.equal(resolveThemeMode(freshPref, 'dark'), 'light');
  assert.equal(await resolveInitialThemePreference(null), 'light');

  // Corrupt stored value also falls back safely to Light default
  emptyDriver.setItem(GLOBAL_THEME_STORAGE_KEY, 'unknown-mode');
  assert.equal(await resolveInitialThemePreference(emptyDriver), 'light');

  // Existing Dark-theme user retains Dark across app restart/update (not forced to Light)
  const existingDarkBacking = new Map<string, string>([
    [GLOBAL_THEME_STORAGE_KEY, 'dark'],
  ]);
  const restartedDarkDriver = createKvMapDriver(existingDarkBacking);
  const restoredDark = await resolveInitialThemePreference(restartedDarkDriver);
  assert.equal(restoredDark, 'dark');
  assert.equal(resolveThemeMode(restoredDark, 'light'), 'dark');

  // Existing System-theme user retains System choice across restarts
  const existingSystemBacking = new Map<string, string>([
    [GLOBAL_THEME_STORAGE_KEY, 'system'],
  ]);
  const restartedSystemDriver = createKvMapDriver(existingSystemBacking);
  const restoredSystem = await resolveInitialThemePreference(restartedSystemDriver);
  assert.equal(restoredSystem, 'system');
  assert.equal(resolveThemeMode(restoredSystem, 'light'), 'light');
  assert.equal(resolveThemeMode(restoredSystem, 'dark'), 'dark');
});
