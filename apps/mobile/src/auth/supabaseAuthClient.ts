import type { AuthSession } from './sessionTypes.ts';

export type AuthErrorCode =
  | 'NOT_CONFIGURED'
  | 'INVALID_EMAIL'
  | 'INVALID_PASSWORD'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_ALREADY_REGISTERED'
  | 'EMAIL_NOT_CONFIRMED'
  | 'TOKEN_EXPIRED'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'AUTH_FAILED';

export interface AuthError {
  code: AuthErrorCode;
  message: string;
}

export type AuthResult<T> = { ok: true; data: T } | { ok: false; error: AuthError };

export interface SignUpOutcome {
  session: AuthSession | null;
  requiresEmailConfirmation: boolean;
  email: string;
}

export interface SupabaseAuthClient {
  isConfigured(): boolean;
  signUp(input: {
    email: string;
    password: string;
    displayName?: string;
    emailRedirectTo?: string;
  }): Promise<AuthResult<SignUpOutcome>>;
  signInWithPassword(input: {
    email: string;
    password: string;
  }): Promise<AuthResult<AuthSession>>;
  refreshSession(refreshToken: string): Promise<AuthResult<AuthSession>>;
  getUser(accessToken: string): Promise<AuthResult<{ userId: string; email: string; displayName?: string }>>;
  sendPasswordResetEmail(input: {
    email: string;
    redirectTo?: string;
  }): Promise<AuthResult<void>>;
  updatePassword(accessToken: string, newPassword: string): Promise<AuthResult<void>>;
  signOut(accessToken: string): Promise<void>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmailInput(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  if (!EMAIL_RE.test(normalized)) {
    return null;
  }
  return normalized;
}

export function validatePasswordInput(password: string): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  return null;
}

/**
 * Extracts Supabase auth/recovery tokens or error messages from `tracci://reset-password#...`
 * or query-string deep links without throwing on malformed URLs.
 */
export function parseAuthCallbackTokens(rawUrl: string): {
  accessToken: string | null;
  refreshToken: string | null;
  expiresIn: number | null;
  type: string | null;
  error: string | null;
  errorDescription: string | null;
} {
  try {
    const [baseAndQuery, hashPart = ''] = rawUrl.split('#');
    const queryPart = baseAndQuery.includes('?') ? baseAndQuery.split('?')[1] : '';
    const hashParams = new URLSearchParams(hashPart);
    const queryParams = new URLSearchParams(queryPart);
    const readParam = (name: string): string | null =>
      hashParams.get(name) ?? queryParams.get(name);
    const rawExpires = readParam('expires_in');
    const parsedExpires = rawExpires ? Number(rawExpires) : Number.NaN;

    return {
      accessToken: readParam('access_token'),
      refreshToken: readParam('refresh_token'),
      expiresIn:
        Number.isFinite(parsedExpires) && parsedExpires > 0 ? parsedExpires : null,
      type: readParam('type'),
      error: readParam('error'),
      errorDescription: readParam('error_description'),
    };
  } catch {
    return {
      accessToken: null,
      refreshToken: null,
      expiresIn: null,
      type: null,
      error: null,
      errorDescription: null,
    };
  }
}

function mapSupabaseError(status: number, body: unknown): AuthError {
  const raw =
    body && typeof body === 'object'
      ? String(
          (body as Record<string, unknown>).msg ??
            (body as Record<string, unknown>).error_description ??
            (body as Record<string, unknown>).message ??
            '',
        )
      : '';
  const lower = raw.toLowerCase();

  if (status === 429) {
    return {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please wait a moment before trying again.',
    };
  }
  if (lower.includes('already registered') || lower.includes('already exists')) {
    return {
      code: 'EMAIL_ALREADY_REGISTERED',
      message: 'An account with this email already exists. Try signing in instead.',
    };
  }
  if (lower.includes('email not confirmed')) {
    return {
      code: 'EMAIL_NOT_CONFIRMED',
      message: 'Please verify your email address via the confirmation link before signing in.',
    };
  }
  if (
    lower.includes('invalid login credentials') ||
    lower.includes('invalid_grant') ||
    status === 400
  ) {
    if (lower.includes('weak') || lower.includes('password')) {
      return {
        code: 'INVALID_PASSWORD',
        message: 'Password does not meet security requirements (minimum 8 characters).',
      };
    }
    return {
      code: 'INVALID_CREDENTIALS',
      message: 'Email or password is incorrect.',
    };
  }
  if (status === 401 || status === 403 || lower.includes('jwt') || lower.includes('expired')) {
    return {
      code: 'TOKEN_EXPIRED',
      message: 'Your session has expired. Please sign in again.',
    };
  }
  return {
    code: 'AUTH_FAILED',
    message: 'Authentication service returned an error. Please try again.',
  };
}

function extractSessionFromPayload(payload: Record<string, unknown>): AuthSession | null {
  const accessToken = typeof payload.access_token === 'string' ? payload.access_token : null;
  const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token : '';
  const expiresIn = typeof payload.expires_in === 'number' ? payload.expires_in : 3600;
  const userObj =
    payload.user && typeof payload.user === 'object'
      ? (payload.user as Record<string, unknown>)
      : null;
  const userId = userObj && typeof userObj.id === 'string' ? userObj.id : null;
  const email = userObj && typeof userObj.email === 'string' ? userObj.email : '';
  const meta =
    userObj && userObj.user_metadata && typeof userObj.user_metadata === 'object'
      ? (userObj.user_metadata as Record<string, unknown>)
      : null;
  const displayName =
    meta && typeof meta.display_name === 'string' && meta.display_name.trim().length > 0
      ? meta.display_name.trim()
      : undefined;

  if (!accessToken || !userId) {
    return null;
  }

  return {
    accessToken,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
    userId,
    email,
    ...(displayName ? { displayName } : {}),
  };
}

export function createSupabaseAuthClient(options: {
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  fetchImpl?: typeof fetch;
}): SupabaseAuthClient {
  const baseUrl = options.supabaseUrl?.replace(/\/+$/, '') ?? null;
  const anonKey = options.supabaseAnonKey ?? null;
  const fetchFn = options.fetchImpl ?? fetch;

  const isConfigured = (): boolean => Boolean(baseUrl && anonKey);

  async function request(
    path: string,
    init: RequestInit & { accessToken?: string },
  ): Promise<AuthResult<Record<string, unknown>>> {
    if (!baseUrl || !anonKey) {
      return {
        ok: false,
        error: {
          code: 'NOT_CONFIGURED',
          message:
            'Supabase authentication is not configured in this build. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.',
        },
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const resp = await fetchFn(`${baseUrl}/auth/v1/${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          apikey: anonKey,
          'Content-Type': 'application/json',
          ...(init.accessToken ? { Authorization: `Bearer ${init.accessToken}` } : {}),
          ...(init.headers ?? {}),
        },
      });
      const text = await resp.text();
      let parsed: unknown = {};
      if (text.trim().length > 0) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = {};
        }
      }
      if (!resp.ok) {
        return { ok: false, error: mapSupabaseError(resp.status, parsed) };
      }
      return {
        ok: true,
        data:
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {},
      };
    } catch {
      return {
        ok: false,
        error: {
          code: 'NETWORK_ERROR',
          message: 'Unable to reach authentication server. Check your internet connection and retry.',
        },
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    isConfigured,

    async signUp({ email, password, displayName, emailRedirectTo }) {
      const cleanEmail = validateEmailInput(email);
      if (!cleanEmail) {
        return { ok: false, error: { code: 'INVALID_EMAIL', message: 'Please enter a valid email address.' } };
      }
      const pwError = validatePasswordInput(password);
      if (pwError) {
        return { ok: false, error: { code: 'INVALID_PASSWORD', message: pwError } };
      }

      const path = emailRedirectTo
        ? `signup?redirect_to=${encodeURIComponent(emailRedirectTo)}`
        : 'signup';
      const res = await request(path, {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          password,
          data: displayName?.trim() ? { display_name: displayName.trim() } : undefined,
        }),
      });
      if (!res.ok) {
        return res;
      }

      const session = extractSessionFromPayload(res.data);
      return {
        ok: true,
        data: {
          session,
          requiresEmailConfirmation: session === null,
          email: cleanEmail,
        },
      };
    },

    async signInWithPassword({ email, password }) {
      const cleanEmail = validateEmailInput(email);
      if (!cleanEmail) {
        return { ok: false, error: { code: 'INVALID_EMAIL', message: 'Please enter a valid email address.' } };
      }
      if (!password) {
        return { ok: false, error: { code: 'INVALID_PASSWORD', message: 'Password is required.' } };
      }

      const res = await request('token?grant_type=password', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      if (!res.ok) {
        return res;
      }
      const session = extractSessionFromPayload(res.data);
      if (!session) {
        return {
          ok: false,
          error: { code: 'AUTH_FAILED', message: 'Authentication server returned an incomplete session.' },
        };
      }
      return { ok: true, data: session };
    },

    async refreshSession(refreshToken) {
      if (!refreshToken.trim()) {
        return { ok: false, error: { code: 'TOKEN_EXPIRED', message: 'Session expired. Please sign in again.' } };
      }
      const res = await request('token?grant_type=refresh_token', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        return res;
      }
      const session = extractSessionFromPayload(res.data);
      if (!session) {
        return { ok: false, error: { code: 'TOKEN_EXPIRED', message: 'Session could not be refreshed.' } };
      }
      return { ok: true, data: session };
    },

    async getUser(accessToken) {
      const res = await request('user', { method: 'GET', accessToken });
      if (!res.ok) {
        return res;
      }
      const userId = typeof res.data.id === 'string' ? res.data.id : null;
      const email = typeof res.data.email === 'string' ? res.data.email : '';
      const meta =
        res.data.user_metadata && typeof res.data.user_metadata === 'object'
          ? (res.data.user_metadata as Record<string, unknown>)
          : null;
      const displayName =
        meta && typeof meta.display_name === 'string' ? meta.display_name.trim() || undefined : undefined;
      if (!userId) {
        return { ok: false, error: { code: 'TOKEN_EXPIRED', message: 'Session is invalid.' } };
      }
      return { ok: true, data: { userId, email, displayName } };
    },

    async sendPasswordResetEmail({ email, redirectTo }) {
      const cleanEmail = validateEmailInput(email);
      if (!cleanEmail) {
        return { ok: false, error: { code: 'INVALID_EMAIL', message: 'Please enter a valid email address.' } };
      }
      const res = await request('recover', {
        method: 'POST',
        body: JSON.stringify({
          email: cleanEmail,
          ...(redirectTo ? { redirect_to: redirectTo } : {}),
        }),
      });
      if (!res.ok) {
        return res;
      }
      return { ok: true, data: undefined };
    },

    async updatePassword(accessToken, newPassword) {
      const pwError = validatePasswordInput(newPassword);
      if (pwError) {
        return { ok: false, error: { code: 'INVALID_PASSWORD', message: pwError } };
      }
      const res = await request('user', {
        method: 'PUT',
        accessToken,
        body: JSON.stringify({ password: newPassword }),
      });
      if (!res.ok) {
        return res;
      }
      return { ok: true, data: undefined };
    },

    async signOut(accessToken) {
      await request('logout', { method: 'POST', accessToken });
    },
  };
}
