import type { TracciColors } from '@tracci/design-tokens';
import type { GoalNodeStatus } from '@tracci/shared-types';
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MoreScreenShell } from '../../components/MoreScreenShell.tsx';
import { useGoalWorkspace } from '../../state/GoalWorkspaceContext';
import { deriveWorkspaceAnalytics } from '../../state/workspaceInsights.ts';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

const ORDERED_STATUSES: readonly GoalNodeStatus[] = [
  'in_progress',
  'available',
  'locked',
  'submitted',
  'approved',
  'completed',
  'rejected',
];

export default function AnalyticsScreen() {
  const { goalOrder, goalsById } = useGoalWorkspace();
  const { colors, statusTokens } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const stats = useMemo(
    () => deriveWorkspaceAnalytics(goalOrder, goalsById),
    [goalOrder, goalsById],
  );

  return (
    <MoreScreenShell
      eyebrow="SUMMARY"
      title="Analytics"
      subtitle="Live totals calculated from your current goal trees."
    >
      <View style={styles.grid}>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{stats.totalMainGoals}</Text>
          <Text style={styles.metricLabel}>Goals ({stats.completedMainGoals} completed)</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{stats.totalMilestones}</Text>
          <Text style={styles.metricLabel}>Milestones ({stats.completedMilestones} completed)</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{stats.totalTasks}</Text>
          <Text style={styles.metricLabel}>Tasks ({stats.completedTasks} completed)</Text>
        </View>
        <View style={styles.metricCard}>
          <Text style={styles.metricValue}>{stats.averageMainGoalProgressPct}%</Text>
          <Text style={styles.metricLabel}>Average Progress</Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Execution details</Text>
        <Text style={styles.rowText}>
          Required tasks done: {stats.completedRequiredTasks} of {stats.requiredTasks}
        </Text>
        <Text style={styles.rowText}>Optional tasks: {stats.optionalTasks}</Text>
        <Text style={styles.rowText}>Approval-required nodes: {stats.approvalGatedNodes}</Text>
        <Text style={styles.rowText}>Logged rejections: {stats.rejectedCountTotal}</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>By status</Text>
        {ORDERED_STATUSES.map((st) => (
          <View key={st} style={styles.distRow}>
            <Text style={[styles.distLabel, { color: statusTokens[st].badgeText }]}>
              {statusTokens[st].label}
            </Text>
            <Text style={styles.distCount}>{stats.statusCounts[st]}</Text>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>By priority</Text>
        {(['critical', 'high', 'medium', 'low', 'none'] as const).map((prio) => (
          <View key={prio} style={styles.distRow}>
            <Text style={styles.distLabel}>{prio === 'none' ? 'Unset' : prio.toUpperCase()}</Text>
            <Text style={styles.distCount}>{stats.priorityCounts[prio]}</Text>
          </View>
        ))}
      </View>
    </MoreScreenShell>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    metricCard: {
      flexGrow: 1,
      minWidth: 150,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 14,
      gap: 4,
    },
    metricValue: { color: colors.text, fontSize: 24, fontWeight: '800' },
    metricLabel: { color: colors.textSecondary, fontSize: 12 },
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 16,
      gap: 8,
    },
    cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 2 },
    rowText: { color: colors.textSecondary, fontSize: 13 },
    distRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 5,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    distLabel: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
    distCount: { color: colors.text, fontSize: 13, fontWeight: '700' },
  });
