import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/AuthContext.tsx';
import { CreateGoalModal } from '../../components/CreateGoalModal.tsx';
import { SyncStatusBanner } from '../../components/SyncStatusBanner.tsx';
import { useGoalWorkspace } from '../../state/GoalWorkspaceContext';
import { deriveGoalCardSummary } from '../../state/goalSummary.ts';
import {
  deriveReviewQueue,
  deriveWorkspaceAnalytics,
  deriveWorkspaceSchedule,
} from '../../state/workspaceInsights.ts';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

/** Home workspace overview built strictly from active goal state. */
export default function HomeTabScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status: authStatus, session } = useAuth();
  const { colors, statusTokens } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const {
    hydrated,
    goalOrder,
    goalsById,
    sampleGoalIds,
    activeGoalId,
    hydrate,
    seedSampleGoal,
  } = useGoalWorkspace();

  const [showCreateModal, setShowCreateModal] = useState(false);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const analytics = useMemo(
    () => deriveWorkspaceAnalytics(goalOrder, goalsById),
    [goalOrder, goalsById],
  );
  const schedule = useMemo(
    () => deriveWorkspaceSchedule(goalOrder, goalsById),
    [goalOrder, goalsById],
  );
  const reviewQueue = useMemo(
    () => deriveReviewQueue(goalOrder, goalsById),
    [goalOrder, goalsById],
  );

  const activeSummary = useMemo(() => {
    const sampleSet = new Set(sampleGoalIds);
    const targetId =
      activeGoalId && Object.hasOwn(goalsById, activeGoalId) ? activeGoalId : goalOrder[0];
    if (!targetId || !Object.hasOwn(goalsById, targetId)) {
      return null;
    }
    return deriveGoalCardSummary(targetId, goalsById[targetId], sampleSet.has(targetId));
  }, [activeGoalId, goalOrder, goalsById, sampleGoalIds]);

  const urgentItems = [...schedule.overdue, ...schedule.dueToday].slice(0, 5);
  const identityLabel =
    session?.displayName ||
    session?.email ||
    (authStatus === 'local_guest' ? 'Guest workspace' : 'Home');

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(insets.top, 16) + 8, paddingBottom: 28 },
      ]}
    >
      <View style={styles.container}>
        <View style={styles.headerRow}>
          <View style={styles.headerText}>
            <Text style={styles.eyebrow}>HOME</Text>
            <Text style={styles.title} numberOfLines={1}>
              {identityLabel}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/onboarding')}
            style={styles.guideBtn}
          >
            <Text style={styles.guideBtnText}>Guide</Text>
          </Pressable>
        </View>

        <SyncStatusBanner />

        {!hydrated ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.mutedText}>Loading goals…</Text>
          </View>
        ) : (
          <>
            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiValue}>{analytics.totalMainGoals}</Text>
                <Text style={styles.kpiLabel}>Goals</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiValue}>
                  {analytics.completedRequiredTasks}/{analytics.requiredTasks}
                </Text>
                <Text style={styles.kpiLabel}>Required Done</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiValue}>{analytics.averageMainGoalProgressPct}%</Text>
                <Text style={styles.kpiLabel}>Avg Progress</Text>
              </View>
              <View style={styles.kpiCard}>
                <Text
                  style={[
                    styles.kpiValue,
                    schedule.overdue.length > 0 && { color: colors.danger },
                  ]}
                >
                  {schedule.overdue.length}
                </Text>
                <Text style={styles.kpiLabel}>Overdue</Text>
              </View>
            </View>

            {activeSummary ? (
              <View style={styles.card}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.sectionEyebrow}>CURRENT GOAL</Text>
                  <Text
                    style={[
                      styles.statusBadge,
                      { color: statusTokens[activeSummary.status].badgeText },
                    ]}
                  >
                    {statusTokens[activeSummary.status].label}
                  </Text>
                </View>
                <Text style={styles.cardTitle}>{activeSummary.title}</Text>
                <Text style={styles.mutedText}>
                  {activeSummary.progress.percentage}% complete ·{' '}
                  {activeSummary.completedTaskCount} of {activeSummary.taskCount} tasks done
                </Text>
                <View style={styles.cardActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      router.push({
                        pathname: '/goals/[goalId]',
                        params: { goalId: activeSummary.goalId },
                      })
                    }
                    style={styles.primaryBtn}
                  >
                    <Text style={styles.primaryBtnText}>Open Goal Tree</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setShowCreateModal(true)}
                    style={styles.secondaryBtn}
                  >
                    <Text style={styles.secondaryBtnText}>New Goal</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>No goals yet</Text>
                <Text style={styles.mutedText}>
                  Create a main goal to start mapping milestones and tasks, or load the sample goal
                  to explore first.
                </Text>
                <View style={styles.cardActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setShowCreateModal(true)}
                    style={styles.primaryBtn}
                  >
                    <Text style={styles.primaryBtnText}>Create Goal</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void seedSampleGoal()}
                    style={styles.secondaryBtn}
                  >
                    <Text style={styles.secondaryBtnText}>Load Sample</Text>
                  </Pressable>
                </View>
              </View>
            )}

            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.sectionTitle}>Due soon</Text>
                <Pressable onPress={() => router.push('/(tabs)/schedule')}>
                  <Text style={styles.linkText}>View schedule →</Text>
                </Pressable>
              </View>
              {urgentItems.length === 0 ? (
                <Text style={styles.mutedText}>
                  Nothing overdue or due today. Add a deadline to any node to track it here.
                </Text>
              ) : (
                urgentItems.map((item) => (
                  <Pressable
                    key={`${item.goalId}:${item.nodeId}`}
                    onPress={() =>
                      router.push({
                        pathname: '/goals/[goalId]',
                        params: { goalId: item.goalId, focusNodeId: item.nodeId },
                      })
                    }
                    style={styles.listRow}
                  >
                    <View style={styles.listRowMain}>
                      <Text style={styles.listRowTitle}>{item.title}</Text>
                      <Text style={styles.listRowSub}>
                        {item.goalTitle} · {item.deadline}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.bucketTag,
                        item.bucket === 'overdue' ? styles.bucketOverdue : styles.bucketToday,
                      ]}
                    >
                      {item.bucket === 'overdue' ? 'Overdue' : 'Today'}
                    </Text>
                  </Pressable>
                ))
              )}
            </View>

            {reviewQueue.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/more/reviews')}
                style={styles.card}
              >
                <Text style={styles.sectionTitle}>
                  Pending reviews ({reviewQueue.length})
                </Text>
                <Text style={styles.mutedText}>
                  Check submitted and rejected items across your goals.
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </View>

      <CreateGoalModal
        visible={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreated={(newGoalId) => {
          setShowCreateModal(false);
          router.push({
            pathname: '/goals/[goalId]',
            params: { goalId: newGoalId },
          });
        }}
      />
    </ScrollView>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 16 },
    container: { width: '100%', maxWidth: 960, alignSelf: 'center', gap: 14 },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    headerText: { flex: 1, minWidth: 0 },
    eyebrow: { color: colors.primaryText, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
    title: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 2 },
    guideBtn: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
    },
    guideBtnText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    loadingCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 20,
      alignItems: 'center',
      gap: 8,
    },
    kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    kpiCard: {
      flexGrow: 1,
      minWidth: 140,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 14,
      gap: 4,
    },
    kpiValue: { color: colors.text, fontSize: 22, fontWeight: '800' },
    kpiLabel: { color: colors.textDim, fontSize: 12, fontWeight: '600' },
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 16,
      gap: 10,
    },
    cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    sectionEyebrow: { color: colors.accentText, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
    sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
    statusBadge: { fontSize: 12, fontWeight: '700' },
    cardTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
    mutedText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    cardActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
    primaryBtn: {
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingHorizontal: 16,
      paddingVertical: 11,
    },
    primaryBtnText: { color: colors.textOnPrimary, fontSize: 14, fontWeight: '700' },
    secondaryBtn: {
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 11,
    },
    secondaryBtnText: { color: colors.text, fontSize: 14, fontWeight: '600' },
    linkText: { color: colors.primaryText, fontSize: 13, fontWeight: '600' },
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      paddingVertical: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    listRowMain: { flex: 1, minWidth: 0 },
    listRowTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
    listRowSub: { color: colors.textDim, fontSize: 12, marginTop: 2 },
    bucketTag: { fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
    bucketOverdue: { color: colors.dangerText, backgroundColor: colors.dangerSurface },
    bucketToday: { color: colors.warningText, backgroundColor: colors.warningSurface },
  });
