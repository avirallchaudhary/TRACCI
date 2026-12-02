import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { SessionStorageDriver } from './sessionTypes.ts';

export * from './sessionTypes.ts';

function createWebStorageDriver(): SessionStorageDriver {
  return {
    async getItem(key: string): Promise<string | null> {
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          return window.localStorage.getItem(key);
        }
      } catch {
        return null;
      }
      return null;
    },
    async setItem(key: string, value: string): Promise<void> {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    },
    async deleteItem(key: string): Promise<void> {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    },
  };
}

export function createDefaultSessionStorageDriver(): SessionStorageDriver {
  if (Platform.OS === 'web') {
    return createWebStorageDriver();
  }
  return {
    getItem: (key) => SecureStore.getItemAsync(key),
    setItem: (key, value) => SecureStore.setItemAsync(key, value),
    deleteItem: (key) => SecureStore.deleteItemAsync(key),
  };
}
