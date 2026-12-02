export interface MobilePublicEnv {
  apiBaseUrl: string | null;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  supportEmail: string;
  appEnv: string;
}

function cleanEnvValue(value: string | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const unquoted = value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
  if (
    !unquoted ||
    unquoted.includes('YOUR_PROJECT_REF') ||
    unquoted.includes('YOUR_SUPABASE_ANON_KEY') ||
    unquoted.includes('YOUR_API_HOST')
  ) {
    return null;
  }
  return unquoted.replace(/\/+$/, '');
}

function cleanHttpUrlValue(value: string | undefined): string | null {
  const cleaned = cleanEnvValue(value);
  if (!cleaned) {
    return null;
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return cleaned;
  } catch {
    return null;
  }
}

/**
 * Reads ONLY public Expo client configuration (`EXPO_PUBLIC_*`).
 * Service-role keys, database passwords, and signing secrets are strictly forbidden here.
 */
export function getMobilePublicEnv(): MobilePublicEnv {
  const apiBaseUrl = cleanHttpUrlValue(process.env.EXPO_PUBLIC_API_URL);
  const supabaseUrl = cleanHttpUrlValue(process.env.EXPO_PUBLIC_SUPABASE_URL);
  const supabaseAnonKey = cleanEnvValue(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
  const supportEmail =
    cleanEnvValue(process.env.EXPO_PUBLIC_SUPPORT_EMAIL) ?? 'support@nuwayx.example';
  const appEnv = cleanEnvValue(process.env.EXPO_PUBLIC_APP_ENV) ?? 'development';

  return {
    apiBaseUrl,
    supabaseUrl,
    supabaseAnonKey,
    supportEmail,
    appEnv,
  };
}

export function isSupabaseAuthConfigured(env: MobilePublicEnv = getMobilePublicEnv()): boolean {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}

export function isCloudApiConfigured(env: MobilePublicEnv = getMobilePublicEnv()): boolean {
  return Boolean(env.apiBaseUrl);
}
