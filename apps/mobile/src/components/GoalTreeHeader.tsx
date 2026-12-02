import type { TracciCanvasTokens, TracciColors } from '@tracci/design-tokens';
import type { GoalNodeStatus, GoalProgress } from '@tracci/shared-types';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export interface GoalTreeHeaderProps {
  title: string | null;
  progress: GoalProgress | null;
  status: GoalNodeStatus | null;
  isSample?: boolean;
  hasTree: boolean;
  showLegend: boolean;
  onBackToDashboard: () => void;
  onAddNode?: () => void;
  onToggleLegend: () => void;
  onZoomOut: () => void;
  onFitToScreen: () => void;
  onZoomIn: () => void;
}

/** Compact command-center header with dashboard navigation, progress, and camera controls. */
export function GoalTreeHeader({
  title,
  progress,
  status,
  isSample = false,
  hasTree,
  showLegend,
  onBackToDashboard,
  onAddNode,
  onToggleLegend,
  onZoomOut,
  onFitToScreen,
  onZoomIn,
}: GoalTreeHeaderProps) {
  const insets = useSafeAreaInsets();
  const { colors, statusTokens, canvasTokens } = useAppTheme();
  const styles = useMemo(
    () => createStyles(colors, canvasTokens),
    [colors, canvasTokens],
  );

  const statusToken = status ? statusTokens[status] : null;
  const percentage = progress ? progress.percentage : 0;

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 10) + 4 }]}>
      <View style={styles.topRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to goals dashboard"
          onPress={onBackToDashboard}
          style={({ pressed }) => [styles.backBtn, pressed && styles.btnPressed]}
        >
          <Text style={styles.backBtnText}>← Goals</Text>
        </Pressable>

        <View style={styles.titleColumn}>
          <View style={styles.eyebrowRow}>
            <Text numberOfLines={1} style={styles.eyebrow}>
              GOAL TREE
            </Text>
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
            {isSample ? (
              <View style={styles.demoPill}>
                <Text style={styles.demoPillText}>DEMO</Text>
              </View>
            ) : null}
          </View>
          <Text numberOfLines={1} style={styles.title}>
            {hasTree && title ? title : 'Goal Tree'}
          </Text>
        </View>

        <View style={styles.modeControls}>
          {hasTree && onAddNode ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add milestone or task node"
              onPress={onAddNode}
              style={({ pressed }) => [
                styles.addNodeBtn,
                pressed && styles.btnPressed,
              ]}
            >
              <Text style={styles.addNodeBtnText}>+ Add Node</Text>
            </Pressable>
          ) : null}
          {hasTree ? (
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
          ) : null}
        </View>
      </View>

      {hasTree && progress ? (
        <View style={styles.bottomRow}>
          <View style={styles.progressCluster}>
            <View style={styles.progressHeader}>
              <Text style={styles.progressPct}>{percentage}%</Text>
              <Text style={styles.progressMeta}>
                {progress.completedRequiredChildren}/{progress.totalRequiredChildren} required
                branches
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

const createStyles = (colors: TracciColors, canvasTokens: TracciCanvasTokens) =>
  StyleSheet.create({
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
      minWidth: 0,
      gap: 2,
    },
    eyebrowRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      columnGap: 6,
      rowGap: 4,
    },
    eyebrow: {
      color: colors.primaryText,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1.2,
      flexShrink: 0,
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
      flexShrink: 0,
      gap: 6,
    },
    addNodeBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.primary,
    },
    addNodeBtnText: {
      color: colors.textOnPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    backBtn: {
      flexShrink: 0,
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    backBtnText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    demoPill: {
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 5,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
    },
    demoPillText: {
      color: colors.primaryText,
      fontSize: 9,
      fontWeight: '700',
      letterSpacing: 0.7,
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
      backgroundColor: colors.accentSoft,
    },
    secondaryBtnText: {
      color: colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    secondaryBtnTextActive: {
      color: colors.accentText,
    },
    bottomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    progressCluster: {
      flex: 1,
      minWidth: 0,
      gap: 5,
    },
    progressHeader: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      columnGap: 8,
      rowGap: 2,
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
      flexShrink: 0,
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
      color: colors.accentText,
      fontSize: 12,
      fontWeight: '700',
    },
    btnPressed: {
      opacity: 0.72,
    },
  });
