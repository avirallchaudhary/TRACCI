import { canvasTokens, colors, statusTokens } from '@tracci/design-tokens';
import type { GoalNodeStatus, GoalProgress } from '@tracci/shared-types';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface GoalTreeHeaderProps {
  title: string | null;
  progress: GoalProgress | null;
  status: GoalNodeStatus | null;
  hasTree: boolean;
  showLegend: boolean;
  onToggleLegend: () => void;
  onZoomOut: () => void;
  onFitToScreen: () => void;
  onZoomIn: () => void;
  onToggleEmpty: () => void;
  onResetSample: () => void;
}

/** Compact command-center header with derived main-goal progress and camera controls. */
export function GoalTreeHeader({
  title,
  progress,
  status,
  hasTree,
  showLegend,
  onToggleLegend,
  onZoomOut,
  onFitToScreen,
  onZoomIn,
  onToggleEmpty,
  onResetSample,
}: GoalTreeHeaderProps) {
  const insets = useSafeAreaInsets();
  const statusToken = status ? statusTokens[status] : null;
  const percentage = progress ? progress.percentage : 0;

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 10) + 4 }]}>
      <View style={styles.topRow}>
        <View style={styles.titleColumn}>
          <View style={styles.eyebrowRow}>
            <Text style={styles.eyebrow}>TRACCI COMMAND</Text>
            {statusToken ? (
              <View
                style={[
                  styles.statusPill,
                  { backgroundColor: statusToken.badgeBackground },
                ]}
              >
                <Text style={[styles.statusPillText, { color: statusToken.badgeText }]}>
                  {statusToken.label}
                </Text>
              </View>
            ) : null}
          </View>
          <Text numberOfLines={1} style={styles.title}>
            {hasTree && title ? title : 'No Active Goal Tree'}
          </Text>
        </View>

        <View style={styles.modeControls}>
          {hasTree ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showLegend ? 'Hide legend and hints' : 'Show legend and hints'}
                onPress={onToggleLegend}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  showLegend && styles.secondaryBtnActive,
                  pressed && styles.btnPressed,
                ]}
              >
                <Text
                  style={[
                    styles.secondaryBtnText,
                    showLegend && styles.secondaryBtnTextActive,
                  ]}
                >
                  Legend
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Reset sample tree"
                onPress={onResetSample}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  pressed && styles.btnPressed,
                ]}
              >
                <Text style={styles.secondaryBtnText}>Reset</Text>
              </Pressable>
            </>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hasTree ? 'Switch to empty state' : 'Load sample tree'}
            onPress={onToggleEmpty}
            style={({ pressed }) => [
              styles.modeBtn,
              !hasTree && styles.modeBtnActive,
              pressed && styles.btnPressed,
            ]}
          >
            <Text style={styles.modeBtnText}>
              {hasTree ? 'Empty' : 'Sample'}
            </Text>
          </Pressable>
        </View>
      </View>

      {hasTree && progress ? (
        <View style={styles.bottomRow}>
          <View style={styles.progressCluster}>
            <View style={styles.progressHeader}>
              <Text style={styles.progressPct}>{percentage}%</Text>
              <Text style={styles.progressMeta}>
                {progress.completedRequiredChildren}/{progress.totalRequiredChildren} required branches
              </Text>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${percentage}%`,
                    backgroundColor: statusToken?.accent ?? colors.accent,
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.zoomGroup}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Zoom out"
              onPress={onZoomOut}
              style={({ pressed }) => [
                styles.zoomBtn,
                pressed && styles.btnPressed,
              ]}
            >
              <Text style={styles.zoomBtnText}>−</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fit tree to screen"
              onPress={onFitToScreen}
              style={({ pressed }) => [
                styles.fitBtn,
                pressed && styles.btnPressed,
              ]}
            >
              <Text style={styles.fitBtnText}>Fit</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Zoom in"
              onPress={onZoomIn}
              style={({ pressed }) => [
                styles.zoomBtn,
                pressed && styles.btnPressed,
              ]}
            >
              <Text style={styles.zoomBtnText}>+</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 14,
    paddingBottom: 10,
    gap: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleColumn: {
    flex: 1,
    gap: 2,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  eyebrow: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  statusPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  modeControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  secondaryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  secondaryBtnActive: {
    borderColor: colors.accent,
    backgroundColor: 'rgba(0, 212, 255, 0.12)',
  },
  secondaryBtnText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  secondaryBtnTextActive: {
    color: colors.accent,
  },
  modeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
  },
  modeBtnActive: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(139, 92, 246, 0.18)',
  },
  modeBtnText: {
    color: colors.text,
    fontSize: 12,
    fontWeight: '600',
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  progressCluster: {
    flex: 1,
    gap: 5,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  progressPct: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  progressMeta: {
    color: colors.textSecondary,
    fontSize: 11,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: canvasTokens.progressTrack,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  zoomGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  zoomBtn: {
    width: 30,
    height: 28,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomBtnText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 18,
  },
  fitBtn: {
    paddingHorizontal: 10,
    height: 28,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fitBtnText: {
    color: colors.accent,
    fontSize: 12,
    fontWeight: '700',
  },
  btnPressed: {
    opacity: 0.72,
  },
});
