export const AUTH_SESSION_STORAGE_KEY = 'tracci.auth.session.v1';
export const OFFLINE_GUEST_MODE_KEY = 'tracci.auth.offline_guest.v1';

export interface AuthSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
  email: string;
  displayName?: string;
}

export interface SessionStorageDriver {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export function createMemorySessionStorageDriver(): SessionStorageDriver {
  const map = new Map<string, string>();
  return {
    async getItem(key: string): Promise<string | null> {
      return map.get(key) ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      map.set(key, value);
    },
    async deleteItem(key: string): Promise<void> {
      map.delete(key);
    },
  };
}

export function isValidAuthSession(value: unknown): value is AuthSession {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.accessToken === 'string' &&
    obj.accessToken.length > 0 &&
    typeof obj.refreshToken === 'string' &&
    typeof obj.expiresAt === 'number' &&
    Number.isFinite(obj.expiresAt) &&
    typeof obj.userId === 'string' &&
    obj.userId.trim().length > 0 &&
    typeof obj.email === 'string'
  );
}

export async function readPersistedSession(
  driver: SessionStorageDriver,
): Promise<AuthSession | null> {
  try {
    const raw = await driver.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    return isValidAuthSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function writePersistedSession(
  driver: SessionStorageDriver,
  session: AuthSession,
): Promise<void> {
  await driver.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(session));
}

export async function clearPersistedSession(
  driver: SessionStorageDriver,
): Promise<void> {
  await driver.deleteItem(AUTH_SESSION_STORAGE_KEY);
}

export async function readOfflineGuestMode(
  driver: SessionStorageDriver,
): Promise<boolean> {
  try {
    return (await driver.getItem(OFFLINE_GUEST_MODE_KEY)) === '1';
  } catch {
    return false;
  }
}

export async function writeOfflineGuestMode(
  driver: SessionStorageDriver,
  enabled: boolean,
): Promise<void> {
  if (enabled) {
    await driver.setItem(OFFLINE_GUEST_MODE_KEY, '1');
  } else {
    await driver.deleteItem(OFFLINE_GUEST_MODE_KEY);
  }
}
