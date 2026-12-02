import type { TracciCanvasTokens, TracciColors } from '@tracci/design-tokens';
import type { GoalPriority } from '@tracci/shared-types';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { GoalCardSummary } from '../state/goalSummary.ts';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export interface GoalCardProps {
  summary: GoalCardSummary;
  isActive: boolean;
  onPress: () => void;
  onDeletePress?: () => void;
  style?: object;
}

function getPriorityStyle(
  priority: GoalPriority,
  colors: TracciColors,
): { label: string; color: string; bg: string; border: string } {
  switch (priority) {
    case 'low':
      return {
        label: 'LOW',
        color: colors.textSecondary,
        bg: colors.surfaceMuted,
        border: colors.borderStrong,
      };
    case 'medium':
      return {
        label: 'MEDIUM',
        color: colors.infoText,
        bg: colors.infoSurface,
        border: colors.infoBorder,
      };
    case 'high':
      return {
        label: 'HIGH',
        color: colors.warningText,
        bg: colors.warningSurface,
        border: colors.warningBorder,
      };
    case 'critical':
      return {
        label: 'CRITICAL',
        color: colors.dangerText,
        bg: colors.dangerSurface,
        border: colors.dangerBorder,
      };
  }
}

/** Responsive summary card for an independent Main Goal on the TRACCI Dashboard. */
export function GoalCard({
  summary,
  isActive,
  onPress,
  onDeletePress,
  style,
}: GoalCardProps) {
  const { colors, statusTokens, canvasTokens } = useAppTheme();
  const styles = useMemo(
    () => createStyles(colors, canvasTokens),
    [colors, canvasTokens],
  );

  const statusToken = statusTokens[summary.status];
  const priorityToken = summary.priority ? getPriorityStyle(summary.priority, colors) : null;
  const pct = summary.progress.percentage;

  return (
    <View style={[styles.card, isActive && styles.cardActive, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open goal tree ${summary.title}`}
        onPress={onPress}
        style={({ pressed }) => [styles.cardBodyPressable, pressed && styles.cardPressed]}
      >
        <View style={styles.topMetaRow}>
          <View
            style={[
              styles.statusPill,
              { backgroundColor: statusToken.badgeBackground },
            ]}
          >
            <View style={[styles.statusDot, { backgroundColor: statusToken.accent }]} />
            <Text style={[styles.statusText, { color: statusToken.badgeText }]}>
              {statusToken.label}
            </Text>
          </View>

          <View style={styles.badgesRight}>
            {summary.isSample ? (
              <View style={styles.demoBadge}>
                <Text style={styles.demoBadgeText}>DEMO</Text>
              </View>
            ) : null}
            {priorityToken ? (
              <View
                style={[
                  styles.priorityBadge,
                  {
                    backgroundColor: priorityToken.bg,
                    borderColor: priorityToken.border,
                  },
                ]}
              >
                <Text style={[styles.priorityText, { color: priorityToken.color }]}>
                  {priorityToken.label}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.titleBlock}>
          <Text numberOfLines={2} style={styles.title}>
            {summary.title}
          </Text>
          {summary.description ? (
            <Text numberOfLines={2} style={styles.description}>
              {summary.description}
            </Text>
          ) : null}
        </View>

        <View style={styles.progressSection}>
          <View style={styles.progressLabels}>
            <Text style={styles.progressPct}>{pct}%</Text>
            <Text style={styles.progressSub}>
              {summary.progress.completedRequiredChildren}/
              {summary.progress.totalRequiredChildren} required branches
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${pct}%`,
                  backgroundColor: statusToken.accent,
                },
              ]}
            />
          </View>
        </View>

        <View style={styles.countsRow}>
          <Text style={styles.countText}>
            {summary.milestoneCount} milestone{summary.milestoneCount === 1 ? '' : 's'}
          </Text>
          <Text style={styles.countSep}>·</Text>
          <Text style={styles.countText}>
            {summary.completedTaskCount}/{summary.taskCount} task
            {summary.taskCount === 1 ? '' : 's'}
          </Text>
          {summary.deadline ? (
            <>
              <Text style={styles.countSep}>·</Text>
              <Text style={styles.deadlineText}>Due {summary.deadline}</Text>
            </>
          ) : null}
        </View>
      </Pressable>

      <View style={styles.footerBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open tree ${summary.title}`}
          onPress={onPress}
          style={({ pressed }) => [styles.openBtn, pressed && styles.cardPressed]}
        >
          <Text style={styles.openHint}>Open Tree →</Text>
        </Pressable>

        {onDeletePress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete main goal ${summary.title}`}
            onPress={onDeletePress}
            style={({ pressed }) => [styles.deleteBtn, pressed && styles.cardPressed]}
          >
            <Text style={styles.deleteBtnText}>Delete</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (colors: TracciColors, canvasTokens: TracciCanvasTokens) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 16,
      gap: 12,
    },
    cardBodyPressable: {
      gap: 12,
    },
    cardActive: {
      borderColor: colors.accent,
    },
    cardPressed: {
      opacity: 0.84,
    },
    topMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    statusPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    statusDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    statusText: {
      fontSize: 11,
      fontWeight: '700',
    },
    badgesRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    demoBadge: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 5,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
    },
    demoBadgeText: {
      color: colors.primaryText,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.8,
    },
    priorityBadge: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 5,
      borderWidth: 1,
    },
    priorityText: {
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.6,
    },
    titleBlock: {
      gap: 4,
    },
    title: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
      lineHeight: 22,
    },
    description: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 18,
    },
    progressSection: {
      gap: 6,
    },
    progressLabels: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: 8,
    },
    progressPct: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    progressSub: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    progressTrack: {
      height: 5,
      borderRadius: 3,
      backgroundColor: canvasTokens.progressTrack,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      borderRadius: 3,
    },
    countsRow: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 5,
    },
    countText: {
      color: colors.textSecondary,
      fontSize: 12,
      fontWeight: '500',
    },
    countSep: {
      color: colors.borderStrong,
      fontSize: 12,
    },
    deadlineText: {
      color: colors.accentText,
      fontSize: 12,
      fontWeight: '600',
    },
    openHint: {
      color: colors.accentText,
      fontSize: 12,
      fontWeight: '700',
    },
    footerBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    openBtn: {
      paddingVertical: 4,
      paddingHorizontal: 2,
    },
    deleteBtn: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      backgroundColor: colors.dangerSurface,
    },
    deleteBtnText: {
      color: colors.dangerText,
      fontSize: 11,
      fontWeight: '700',
    },
  });
