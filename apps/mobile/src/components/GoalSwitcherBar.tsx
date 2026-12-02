import type { TracciColors } from '@tracci/design-tokens';
import type { GoalId } from '@tracci/shared-types';
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { GoalCardSummary } from '../state/goalSummary.ts';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export interface GoalSwitcherBarProps {
  goals: readonly GoalCardSummary[];
  currentGoalId: GoalId;
  onSelectGoal: (goalId: GoalId) => void;
}

/** Compact horizontal Goal Switcher inside the Goal Tree workspace for jumping between Main Goals. */
export function GoalSwitcherBar({
  goals,
  currentGoalId,
  onSelectGoal,
}: GoalSwitcherBarProps) {
  const { colors, statusTokens } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (goals.length <= 1) {
    return null;
  }

  return (
    <View style={styles.bar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <Text style={styles.prefixLabel}>GOALS</Text>
        {goals.map((goal) => {
          const isCurrent = goal.goalId === currentGoalId;
          const token = statusTokens[goal.status];
          return (
            <Pressable
              key={goal.goalId}
              accessibilityRole="button"
              accessibilityState={{ selected: isCurrent }}
              accessibilityLabel={`Switch to goal ${goal.title}`}
              onPress={() => {
                if (!isCurrent) {
                  onSelectGoal(goal.goalId);
                }
              }}
              style={({ pressed }) => [
                styles.pill,
                isCurrent && styles.pillActive,
                pressed && styles.pillPressed,
              ]}
            >
              <View style={[styles.dot, { backgroundColor: token.accent }]} />
              <Text
                numberOfLines={1}
                style={[styles.pillTitle, isCurrent && styles.pillTitleActive]}
              >
                {goal.title}
              </Text>
              <Text style={styles.pillPct}>{goal.progress.percentage}%</Text>
              {goal.isSample ? (
                <Text style={styles.demoTag}>DEMO</Text>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    bar: {
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingVertical: 7,
    },
    scrollContent: {
      paddingHorizontal: 14,
      alignItems: 'center',
      gap: 8,
    },
    prefixLabel: {
      color: colors.textSecondary,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1.1,
      marginRight: 2,
    },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      maxWidth: 230,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    pillActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    pillPressed: {
      opacity: 0.78,
    },
    dot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
    },
    pillTitle: {
      flexShrink: 1,
      color: colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    pillTitleActive: {
      color: colors.text,
    },
    pillPct: {
      color: colors.accentText,
      fontSize: 11,
      fontWeight: '700',
    },
    demoTag: {
      color: colors.primaryText,
      fontSize: 9,
      fontWeight: '700',
      letterSpacing: 0.6,
    },
  });
