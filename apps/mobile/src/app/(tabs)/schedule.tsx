import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGoalWorkspace } from '../../state/GoalWorkspaceContext';
import {
  type ScheduleNodeItem,
  deriveWorkspaceSchedule,
} from '../../state/workspaceInsights.ts';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

function ScheduleSection({
  title,
  items,
  tone,
  colors,
  styles,
  onSelect,
}: {
  title: string;
  items: readonly ScheduleNodeItem[];
  tone: 'danger' | 'warning' | 'accent' | 'neutral' | 'success';
  colors: TracciColors;
  styles: ReturnType<typeof createStyles>;
  onSelect: (item: ScheduleNodeItem) => void;
}) {
  if (items.length === 0) {
    return null;
  }
  const headingColor =
    tone === 'danger'
      ? colors.dangerText
      : tone === 'warning'
        ? colors.warningText
        : tone === 'accent'
          ? colors.accentText
          : tone === 'success'
            ? colors.successText
            : colors.textSecondary;

  return (
    <View style={styles.sectionCard}>
      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: headingColor }]}>{title}</Text>
        <Text style={styles.sectionCount}>{items.length}</Text>
      </View>
      {items.map((item) => (
        <Pressable
          key={`${item.goalId}:${item.nodeId}`}
          accessibilityRole="button"
          onPress={() => onSelect(item)}
          style={styles.itemRow}
        >
          <View style={styles.itemMain}>
            <Text style={styles.itemTitle}>{item.title}</Text>
            <Text style={styles.itemSub}>
              {item.goalTitle} · {item.kind === 'main_goal' ? 'Main Goal' : item.kind}
            </Text>
          </View>
          <View style={styles.itemRight}>
            <Text style={styles.deadlineText}>{item.deadline}</Text>
            <Text style={styles.requiredText}>
              {item.isRequired ? 'Required' : 'Optional'}
            </Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

/** Deadline tracker computed from active goal and task deadlines. */
export default function ScheduleTabScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { goalOrder, goalsById } = useGoalWorkspace();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const schedule = useMemo(
    () => deriveWorkspaceSchedule(goalOrder, goalsById),
    [goalOrder, goalsById],
  );

  const totalScheduled =
    schedule.overdue.length +
    schedule.dueToday.length +
    schedule.upcoming.length +
    schedule.later.length +
    schedule.completed.length;

  const openNode = (item: ScheduleNodeItem) => {
    router.push({
      pathname: '/goals/[goalId]',
      params: { goalId: item.goalId, focusNodeId: item.nodeId },
    });
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(insets.top, 16) + 8, paddingBottom: 28 },
      ]}
    >
      <View style={styles.container}>
        <Text style={styles.eyebrow}>TODAY · {schedule.referenceDate}</Text>
        <Text style={styles.title}>Schedule</Text>
        <Text style={styles.subtitle}>
          Deadlines from your active goals. Tap any row to open it in its tree.
        </Text>

        {totalScheduled === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>No deadlines yet</Text>
            <Text style={styles.emptyText}>
              {schedule.undatedIncompleteCount > 0
                ? `${schedule.undatedIncompleteCount} open item(s) have no deadline. Add a date to any goal, milestone, or task to see it here.`
                : 'Add a deadline to any goal, milestone, or task to track due dates here.'}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/(tabs)/goals')}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Open Goals</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <ScheduleSection
              title="Overdue"
              items={schedule.overdue}
              tone="danger"
              colors={colors}
              styles={styles}
              onSelect={openNode}
            />
            <ScheduleSection
              title="Due Today"
              items={schedule.dueToday}
              tone="warning"
              colors={colors}
              styles={styles}
              onSelect={openNode}
            />
            <ScheduleSection
              title="Next 7 Days"
              items={schedule.upcoming}
              tone="accent"
              colors={colors}
              styles={styles}
              onSelect={openNode}
            />
            <ScheduleSection
              title="Later"
              items={schedule.later}
              tone="neutral"
              colors={colors}
              styles={styles}
              onSelect={openNode}
            />
            <ScheduleSection
              title="Completed"
              items={schedule.completed}
              tone="success"
              colors={colors}
              styles={styles}
              onSelect={openNode}
            />
            {schedule.undatedIncompleteCount > 0 ? (
              <Text style={styles.footnote}>
                {schedule.undatedIncompleteCount} open item(s) without a deadline are not listed.
              </Text>
            ) : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 16 },
    container: { width: '100%', maxWidth: 960, alignSelf: 'center', gap: 12 },
    eyebrow: { color: colors.primaryText, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
    title: { color: colors.text, fontSize: 26, fontWeight: '800' },
    subtitle: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    emptyCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 20,
      gap: 10,
    },
    emptyTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
    emptyText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    primaryBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    primaryBtnText: { color: colors.textOnPrimary, fontSize: 14, fontWeight: '700' },
    sectionCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 14,
      gap: 8,
    },
    sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    sectionTitle: { fontSize: 14, fontWeight: '800', letterSpacing: 0.3 },
    sectionCount: { color: colors.textDim, fontSize: 12, fontWeight: '700' },
    itemRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 10,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    itemMain: { flex: 1, minWidth: 0 },
    itemTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
    itemSub: { color: colors.textDim, fontSize: 12, marginTop: 2 },
    itemRight: { alignItems: 'flex-end' },
    deadlineText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    requiredText: { color: colors.textDim, fontSize: 11, marginTop: 2 },
    footnote: { color: colors.textDim, fontSize: 12, textAlign: 'center', paddingTop: 4 },
  });
