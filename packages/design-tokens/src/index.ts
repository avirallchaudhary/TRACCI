import type { GoalNodeStatus } from '@tracci/shared-types';

/** Core TRACCI color palette tokens. */
export const palette = {
  obsidian: '#101018',
  manaViolet: '#8B5CF6',
  electricCyan: '#00D4FF',
  crimson: '#F43F5E',
  emerald: '#22C55E',
  amber: '#F59E0B',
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

/** Semantic color roles for TRACCI surfaces, accents, and states. */
export const colors = {
  background: palette.obsidian,
  surface: palette.surfaceElevated,
  surfaceMuted: palette.surfaceMuted,
  border: palette.borderSubtle,
  gridDot: palette.gridDot,
  primary: palette.manaViolet,
  accent: palette.electricCyan,
  danger: palette.crimson,
  success: palette.emerald,
  warning: palette.amber,
  text: palette.textPrimary,
  textSecondary: palette.textSecondary,
  textMuted: palette.textSecondary,
  textDim: palette.textMuted,
} as const;

export type TracciColors = typeof colors;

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

/** Exhaustive visual mapping for all seven TRACCI GoalNodeStatus states. */
export const statusTokens: Readonly<Record<GoalNodeStatus, GoalStatusToken>> = {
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
    connector: '#5B3FA6',
  },
  in_progress: {
    label: 'In Progress',
    surface: palette.surfaceElevated,
    border: palette.electricCyan,
    accent: palette.electricCyan,
    badgeBackground: 'rgba(0, 212, 255, 0.15)',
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
    badgeBackground: 'rgba(34, 197, 94, 0.2)',
    badgeText: '#86EFAC',
    text: palette.textPrimary,
    connector: palette.emerald,
  },
} as const;

/** Connector styling tokens for hierarchy vs. prerequisite edges and selection. */
export const canvasTokens = {
  selectionRing: palette.electricCyan,
  selectionGlow: 'rgba(0, 212, 255, 0.22)',
  prerequisitePending: '#475569',
  prerequisiteMet: palette.manaViolet,
  progressTrack: '#222234',
} as const;
