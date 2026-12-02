import type { GoalNodeStatus } from '@tracci/shared-types';

export type ThemeMode = 'dark' | 'light';
export type ThemePreference = 'light' | 'dark' | 'system';

/** Core TRACCI color palette tokens. */
export const palette = {
  obsidian: '#101018',
  manaViolet: '#8B5CF6',
  manaVioletLightMode: '#6D28D9',
  electricCyan: '#22D3EE',
  electricCyanLightMode: '#0891B2',
  crimson: '#F43F5E',
  crimsonLightMode: '#E11D48',
  emerald: '#22C55E',
  emeraldLightMode: '#16A34A',
  amber: '#F59E0B',
  amberLightMode: '#D97706',
  surfaceElevated: '#181826',
  surfaceMuted: '#14141F',
  surfaceRejected: '#1D141B',
  surfaceCompleted: '#121D1A',
  borderSubtle: '#26263A',
  gridDot: '#1E1E2E',
  textPrimary: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
} as const;

export interface TracciColors {
  readonly background: string;
  readonly surface: string;
  readonly surfaceMuted: string;
  readonly surfaceElevated: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly gridDot: string;
  readonly primary: string;
  readonly primarySoft: string;
  readonly primaryBorder: string;
  readonly primaryText: string;
  readonly accent: string;
  readonly accentSoft: string;
  readonly accentText: string;
  readonly danger: string;
  readonly dangerSurface: string;
  readonly dangerBorder: string;
  readonly dangerText: string;
  readonly success: string;
  readonly successSurface: string;
  readonly successBorder: string;
  readonly successText: string;
  readonly warning: string;
  readonly warningSurface: string;
  readonly warningBorder: string;
  readonly warningText: string;
  readonly info: string;
  readonly infoSurface: string;
  readonly infoBorder: string;
  readonly infoText: string;
  readonly text: string;
  readonly textSecondary: string;
  readonly textMuted: string;
  readonly textDim: string;
  readonly textOnPrimary: string;
  readonly overlay: string;
}

/** Semantic dark theme color roles. */
export const darkColors: TracciColors = {
  background: palette.obsidian,
  surface: palette.surfaceElevated,
  surfaceMuted: palette.surfaceMuted,
  surfaceElevated: '#202032',
  border: palette.borderSubtle,
  borderStrong: '#383854',
  gridDot: palette.gridDot,
  primary: palette.manaViolet,
  primarySoft: 'rgba(139, 92, 246, 0.14)',
  primaryBorder: 'rgba(139, 92, 246, 0.36)',
  primaryText: '#C4B5FD',
  accent: palette.electricCyan,
  accentSoft: 'rgba(34, 211, 238, 0.14)',
  accentText: '#67E8F9',
  danger: palette.crimson,
  dangerSurface: 'rgba(244, 63, 94, 0.14)',
  dangerBorder: 'rgba(244, 63, 94, 0.40)',
  dangerText: '#FDA4AF',
  success: palette.emerald,
  successSurface: 'rgba(34, 197, 94, 0.14)',
  successBorder: 'rgba(34, 197, 94, 0.38)',
  successText: '#86EFAC',
  warning: palette.amber,
  warningSurface: 'rgba(245, 158, 11, 0.14)',
  warningBorder: 'rgba(245, 158, 11, 0.38)',
  warningText: '#FCD34D',
  info: '#3B82F6',
  infoSurface: 'rgba(59, 130, 246, 0.14)',
  infoBorder: 'rgba(59, 130, 246, 0.36)',
  infoText: '#93C5FD',
  text: palette.textPrimary,
  textSecondary: palette.textSecondary,
  textMuted: palette.textSecondary,
  textDim: palette.textMuted,
  textOnPrimary: '#FFFFFF',
  overlay: 'rgba(0, 0, 0, 0.72)',
};

/** Semantic light theme color roles with high legibility and subtle violet/cyan accents. */
export const lightColors: TracciColors = {
  background: '#F6F7FB',
  surface: '#FFFFFF',
  surfaceMuted: '#EEF1F7',
  surfaceElevated: '#F1F4F9',
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',
  gridDot: '#D6DCE6',
  primary: palette.manaVioletLightMode,
  primarySoft: 'rgba(109, 40, 217, 0.10)',
  primaryBorder: 'rgba(109, 40, 217, 0.26)',
  primaryText: '#5B21B6',
  accent: palette.electricCyanLightMode,
  accentSoft: 'rgba(8, 145, 178, 0.10)',
  accentText: '#0E7490',
  danger: palette.crimsonLightMode,
  dangerSurface: '#FFF1F2',
  dangerBorder: '#FECDD3',
  dangerText: '#BE123C',
  success: palette.emeraldLightMode,
  successSurface: '#F0FDF4',
  successBorder: '#BBF7D0',
  successText: '#15803D',
  warning: palette.amberLightMode,
  warningSurface: '#FFFBEB',
  warningBorder: '#FDE68A',
  warningText: '#B45309',
  info: '#2563EB',
  infoSurface: '#EFF6FF',
  infoBorder: '#BFDBFE',
  infoText: '#1D4ED8',
  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#475569',
  textDim: '#64748B',
  textOnPrimary: '#FFFFFF',
  overlay: 'rgba(15, 23, 42, 0.42)',
};

/** Default color export preserved for static dark compatibility. */
export const colors: TracciColors = darkColors;

/** Visual tokens applied to goal nodes and connectors for a specific status. */
export interface GoalStatusToken {
  label: string;
  surface: string;
  border: string;
  accent: string;
  badgeBackground: string;
  badgeText: string;
  text: string;
  connector: string;
}

/** Exhaustive dark-theme visual mapping for all seven TRACCI GoalNodeStatus states. */
export const darkStatusTokens: Readonly<Record<GoalNodeStatus, GoalStatusToken>> = {
  locked: {
    label: 'Locked',
    surface: palette.surfaceMuted,
    border: palette.borderSubtle,
    accent: palette.textMuted,
    badgeBackground: 'rgba(100, 116, 139, 0.14)',
    badgeText: palette.textSecondary,
    text: palette.textMuted,
    connector: '#2A2A3E',
  },
  available: {
    label: 'Available',
    surface: palette.surfaceElevated,
    border: palette.manaViolet,
    accent: palette.manaViolet,
    badgeBackground: 'rgba(139, 92, 246, 0.16)',
    badgeText: '#C4B5FD',
    text: palette.textPrimary,
    connector: '#6D4CD9',
  },
  in_progress: {
    label: 'In Progress',
    surface: palette.surfaceElevated,
    border: palette.electricCyan,
    accent: palette.electricCyan,
    badgeBackground: 'rgba(34, 211, 238, 0.15)',
    badgeText: '#67E8F9',
    text: palette.textPrimary,
    connector: palette.electricCyan,
  },
  submitted: {
    label: 'Submitted',
    surface: palette.surfaceElevated,
    border: palette.amber,
    accent: palette.amber,
    badgeBackground: 'rgba(245, 158, 11, 0.16)',
    badgeText: '#FCD34D',
    text: palette.textPrimary,
    connector: palette.amber,
  },
  approved: {
    label: 'Approved',
    surface: palette.surfaceElevated,
    border: palette.emerald,
    accent: palette.emerald,
    badgeBackground: 'rgba(34, 197, 94, 0.16)',
    badgeText: '#86EFAC',
    text: palette.textPrimary,
    connector: palette.emerald,
  },
  rejected: {
    label: 'Rejected',
    surface: palette.surfaceRejected,
    border: palette.crimson,
    accent: palette.crimson,
    badgeBackground: 'rgba(244, 63, 94, 0.18)',
    badgeText: '#FDA4AF',
    text: palette.textPrimary,
    connector: palette.crimson,
  },
  completed: {
    label: 'Completed',
    surface: palette.surfaceCompleted,
    border: palette.emerald,
    accent: palette.emerald,
    badgeBackground: 'rgba(34, 197, 94, 0.20)',
    badgeText: '#86EFAC',
    text: palette.textPrimary,
    connector: palette.emerald,
  },
} as const;

/** Exhaustive light-theme visual mapping for all seven TRACCI GoalNodeStatus states. */
export const lightStatusTokens: Readonly<Record<GoalNodeStatus, GoalStatusToken>> = {
  locked: {
    label: 'Locked',
    surface: '#F1F5F9',
    border: '#CBD5E1',
    accent: '#64748B',
    badgeBackground: '#E2E8F0',
    badgeText: '#475569',
    text: '#64748B',
    connector: '#CBD5E1',
  },
  available: {
    label: 'Available',
    surface: '#FFFFFF',
    border: palette.manaVioletLightMode,
    accent: palette.manaVioletLightMode,
    badgeBackground: 'rgba(109, 40, 217, 0.10)',
    badgeText: '#5B21B6',
    text: '#0F172A',
    connector: '#7C3AED',
  },
  in_progress: {
    label: 'In Progress',
    surface: '#FFFFFF',
    border: palette.electricCyanLightMode,
    accent: palette.electricCyanLightMode,
    badgeBackground: 'rgba(8, 145, 178, 0.10)',
    badgeText: '#0E7490',
    text: '#0F172A',
    connector: '#0891B2',
  },
  submitted: {
    label: 'Submitted',
    surface: '#FFFFFF',
    border: palette.amberLightMode,
    accent: palette.amberLightMode,
    badgeBackground: '#FEF3C7',
    badgeText: '#B45309',
    text: '#0F172A',
    connector: '#D97706',
  },
  approved: {
    label: 'Approved',
    surface: '#FFFFFF',
    border: palette.emeraldLightMode,
    accent: palette.emeraldLightMode,
    badgeBackground: '#DCFCE7',
    badgeText: '#15803D',
    text: '#0F172A',
    connector: '#16A34A',
  },
  rejected: {
    label: 'Rejected',
    surface: '#FFF5F6',
    border: palette.crimsonLightMode,
    accent: palette.crimsonLightMode,
    badgeBackground: '#FFE4E6',
    badgeText: '#BE123C',
    text: '#0F172A',
    connector: '#E11D48',
  },
  completed: {
    label: 'Completed',
    surface: '#F4FBF7',
    border: palette.emeraldLightMode,
    accent: palette.emeraldLightMode,
    badgeBackground: '#DCFCE7',
    badgeText: '#15803D',
    text: '#0F172A',
    connector: '#16A34A',
  },
} as const;

export const statusTokens = darkStatusTokens;

export interface TracciCanvasTokens {
  readonly selectionRing: string;
  readonly selectionGlow: string;
  readonly prerequisitePending: string;
  readonly prerequisiteMet: string;
  readonly progressTrack: string;
}

export const darkCanvasTokens: TracciCanvasTokens = {
  selectionRing: palette.electricCyan,
  selectionGlow: 'rgba(34, 211, 238, 0.14)',
  prerequisitePending: '#475569',
  prerequisiteMet: palette.manaViolet,
  progressTrack: '#222234',
};

export const lightCanvasTokens: TracciCanvasTokens = {
  selectionRing: palette.electricCyanLightMode,
  selectionGlow: 'rgba(8, 145, 178, 0.12)',
  prerequisitePending: '#94A3B8',
  prerequisiteMet: palette.manaVioletLightMode,
  progressTrack: '#E2E8F0',
};

export const canvasTokens = darkCanvasTokens;

export interface TracciThemeTokens {
  readonly mode: ThemeMode;
  readonly colors: TracciColors;
  readonly statusTokens: Readonly<Record<GoalNodeStatus, GoalStatusToken>>;
  readonly canvasTokens: TracciCanvasTokens;
}

export const themes: Readonly<Record<ThemeMode, TracciThemeTokens>> = {
  dark: {
    mode: 'dark',
    colors: darkColors,
    statusTokens: darkStatusTokens,
    canvasTokens: darkCanvasTokens,
  },
  light: {
    mode: 'light',
    colors: lightColors,
    statusTokens: lightStatusTokens,
    canvasTokens: lightCanvasTokens,
  },
};

export function resolveThemeMode(
  preference: ThemePreference,
  systemScheme: 'light' | 'dark' | null | undefined,
): ThemeMode {
  if (preference === 'light' || preference === 'dark') {
    return preference;
  }
  return systemScheme === 'light' ? 'light' : 'dark';
}

export function getThemeTokens(mode: ThemeMode): TracciThemeTokens {
  return themes[mode];
}
