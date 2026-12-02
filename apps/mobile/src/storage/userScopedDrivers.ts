import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import {
  type AsyncKeyValueDriver,
  type GoalRepository,
  KeyValueGoalRepository,
  MemoryGoalRepository,
  WebStorageGoalRepository,
  getSafeWebLocalStorage,
} from './goalRepository.ts';
export {
  scopedMigrationFlagKey,
  scopedOutboxStorageKey,
  scopedRevisionsStorageKey,
  scopedWorkspaceStorageKey,
} from './storageKeys.ts';

export function createPlatformKeyValueDriver(): AsyncKeyValueDriver | null {
  if (Platform.OS === 'web') {
    const ls = getSafeWebLocalStorage();
    if (!ls) return null;
    return {
      getItem: (key) => ls.getItem(key),
      setItem: (key, val) => ls.setItem(key, val),
      removeItem: (key) => ls.removeItem(key),
    };
  }
  if (
    AsyncStorage &&
    typeof AsyncStorage.getItem === 'function' &&
    typeof AsyncStorage.setItem === 'function' &&
    typeof AsyncStorage.removeItem === 'function'
  ) {
    return AsyncStorage;
  }
  return null;
}

export function createMemoryKeyValueDriver(): AsyncKeyValueDriver {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

/**
 * Returns a GoalRepository isolated to `scopeKey` (`user.<userId>` or `'local_guest'`)
 * so cached workspaces never leak across account switches.
 */
export function createScopedGoalRepository(
  storageKey: string,
  driver?: AsyncKeyValueDriver | null,
): GoalRepository {
  const resolvedDriver = driver === undefined ? createPlatformKeyValueDriver() : driver;
  if (!resolvedDriver) {
    return new MemoryGoalRepository();
  }
  if (Platform.OS === 'web' && driver === undefined) {
    const ls = getSafeWebLocalStorage();
    if (ls) {
      return new WebStorageGoalRepository(ls, storageKey);
    }
  }
  return new KeyValueGoalRepository('ScopedKeyValueStorage', resolvedDriver, storageKey);
}
