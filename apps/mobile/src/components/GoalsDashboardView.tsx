import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGoalWorkspace } from '../state/GoalWorkspaceContext';
import {
  type GoalCardSummary,
  deriveGoalCardSummary,
} from '../state/goalSummary.ts';
import { useAppTheme } from '../theme/ThemeContext.tsx';
import { CreateGoalModal } from './CreateGoalModal.tsx';
import { DeleteNodeDialog } from './DeleteNodeDialog.tsx';
import { GoalCard } from './GoalCard.tsx';
import { GoalTreeEmptyState } from './GoalTreeEmptyState.tsx';
import { SyncStatusBanner } from './SyncStatusBanner.tsx';

/** Reusable Multi-Goal Dashboard view backing the Goals tab and legacy dashboard entry. */
export function GoalsDashboardView() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const isWide = windowWidth >= 768;
  const isDesktop = windowWidth >= 1160;
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const {
    hydrated,
    isMutating,
    goalOrder,
    goalsById,
    sampleGoalIds,
    activeGoalId,
    storageError,
    corruptStorageDetected,
    hydrate,
    seedSampleGoal,
    setActiveGoal,
    deleteMainGoal,
    clearCorruptWorkspace,
  } = useGoalWorkspace();

  const [confirmReset, setConfirmReset] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteDialogState, setDeleteDialogState] = useState<{
    visible: boolean;
    summary: GoalCardSummary | null;
    sessionCounter: number;
  }>({ visible: false, summary: null, sessionCounter: 0 });
  const [actionError, setActionError] = useState<string | null>(null);

  const sampleSet = useMemo(() => new Set(sampleGoalIds), [sampleGoalIds]);

  const goalSummaries = useMemo<GoalCardSummary[]>(() => {
    const items: GoalCardSummary[] = [];
    for (const goalId of goalOrder) {
      if (!Object.hasOwn(goalsById, goalId)) {
        continue;
      }
      const summary = deriveGoalCardSummary(
        goalId,
        goalsById[goalId],
        sampleSet.has(goalId),
      );
      if (summary) {
        items.push(summary);
      }
    }
    return items;
  }, [goalOrder, goalsById, sampleSet]);

  const handleOpenGoal = (goalId: string) => {
    setActionError(null);
    void setActiveGoal(goalId);
    router.push({
      pathname: '/goals/[goalId]',
      params: { goalId },
    });
  };

  const handleSeedDemo = async () => {
    setActionError(null);
    const res = await seedSampleGoal();
    if (!res.ok) {
      setActionError(res.error.message);
    }
  };

  const handleClearCorrupt = async () => {
    if (!confirmReset) {
      setConfirmReset(true);
      return;
    }
    setActionError(null);
    const res = await clearCorruptWorkspace();
    if (res.ok) {
      setConfirmReset(false);
    } else {
      setActionError(res.error.message);
    }
  };

  const cardWidthStyle = isDesktop
    ? styles.cardThird
    : isWide
      ? styles.cardHalf
      : styles.cardFull;

  return (
    <View style={styles.screen}>
      <View
        style={[
          styles.header,
          { paddingTop: Math.max(insets.top, 12) + 6 },
        ]}
      >
        <View style={styles.headerTextCol}>
          <Text style={styles.eyebrow}>WORKSPACE</Text>
          <Text style={styles.heading}>Goals</Text>
          <Text style={styles.subheading}>
            {hydrated
              ? `${goalSummaries.length} main goal${goalSummaries.length === 1 ? '' : 's'}`
              : 'Loading goals…'}
          </Text>
        </View>

        {hydrated && !corruptStorageDetected ? (
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Create new main goal"
              disabled={isMutating}
              onPress={() => setShowCreateModal(true)}
              style={({ pressed }) => [
                styles.primaryCtaBtn,
                isMutating && styles.btnDisabled,
                pressed && styles.btnPressed,
              ]}
            >
              <Text style={styles.primaryCtaText}>+ New Main Goal</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Load independent demo goal tree"
              disabled={isMutating}
              onPress={handleSeedDemo}
              style={({ pressed }) => [
                styles.demoCtaBtn,
                isMutating && styles.btnDisabled,
                pressed && styles.btnPressed,
              ]}
            >
              <Text style={styles.demoCtaText}>+ Load Demo Goal</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <View style={styles.syncWrap}>
        <SyncStatusBanner />
      </View>

      {storageError && !corruptStorageDetected ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>
            [{storageError.code}] {storageError.message}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry workspace load"
            onPress={() => void hydrate()}
            style={({ pressed }) => [styles.retryBtn, pressed && styles.btnPressed]}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {actionError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>{actionError}</Text>
        </View>
      ) : null}

      {!hydrated ? (
        <View style={styles.loadingState}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.loadingText}>Loading goals…</Text>
        </View>
      ) : corruptStorageDetected ? (
        <GoalTreeEmptyState
          tone="danger"
          badge="RECOVERY NEEDED"
          title="Saved workspace data could not be read"
          body={
            confirmReset
              ? 'Your stored data is still preserved. Confirm below only if you want to clear corrupted local storage and start fresh.'
              : `${storageError?.message ?? 'Saved workspace data failed validation.'} TRACCI kept the data untouched so nothing is lost.`
          }
          primaryLabel={
            confirmReset
              ? 'Confirm Clear Storage'
              : 'Reset Corrupted Storage…'
          }
          onPrimaryPress={() => void handleClearCorrupt()}
          secondaryLabel={confirmReset ? 'Cancel Reset' : 'Retry'}
          onSecondaryPress={() => {
            if (confirmReset) {
              setConfirmReset(false);
            } else {
              void hydrate();
            }
          }}
        />
      ) : goalSummaries.length === 0 ? (
        <GoalTreeEmptyState
          badge="GOALS"
          title="No goals yet"
          body="Create a main goal with milestones and tasks, or load the sample goal tree to try out dependencies and reviews."
          primaryLabel="+ Create Main Goal"
          onPrimaryPress={() => setShowCreateModal(true)}
          secondaryLabel="Load Sample Goal"
          onSecondaryPress={() => void handleSeedDemo()}
        />
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.gridContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 16 },
          ]}
        >
          <View style={styles.grid}>
            {goalSummaries.map((summary) => (
              <GoalCard
                key={summary.goalId}
                summary={summary}
                isActive={summary.goalId === activeGoalId}
                onPress={() => handleOpenGoal(summary.goalId)}
                onDeletePress={() =>
                  setDeleteDialogState((prev) => ({
                    visible: true,
                    summary,
                    sessionCounter: prev.sessionCounter + 1,
                  }))
                }
                style={cardWidthStyle}
              />
            ))}
          </View>
        </ScrollView>
      )}

      <CreateGoalModal
        visible={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreated={(goalId) => {
          setShowCreateModal(false);
          router.push({
            pathname: '/goals/[goalId]',
            params: { goalId },
          });
        }}
      />

      <DeleteNodeDialog
        visible={deleteDialogState.visible}
        mode="main_goal"
        goalSummary={deleteDialogState.summary}
        isMutating={isMutating}
        sessionKey={`dash-del-${deleteDialogState.summary?.goalId ?? 'none'}-${deleteDialogState.sessionCounter}`}
        onClose={() =>
          setDeleteDialogState((prev) => ({ ...prev, visible: false }))
        }
        onConfirmDeleteMainGoal={(goalId) => deleteMainGoal(goalId)}
        onDeleted={() =>
          setDeleteDialogState((prev) => ({
            ...prev,
            visible: false,
            summary: null,
          }))
        }
      />
    </View>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    header: {
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingHorizontal: 18,
      paddingBottom: 14,
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'flex-end',
      justifyContent: 'space-between',
      gap: 12,
    },
    headerTextCol: {
      gap: 3,
    },
    eyebrow: {
      color: colors.primaryText,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 1.4,
    },
    heading: {
      color: colors.text,
      fontSize: 24,
      fontWeight: '700',
    },
    subheading: {
      color: colors.textSecondary,
      fontSize: 13,
    },
    headerActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    primaryCtaBtn: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 10,
      backgroundColor: colors.primary,
    },
    primaryCtaText: {
      color: colors.textOnPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    demoCtaBtn: {
      paddingHorizontal: 14,
      paddingVertical: 9,
      borderRadius: 10,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    demoCtaText: {
      color: colors.accentText,
      fontSize: 13,
      fontWeight: '700',
    },
    btnDisabled: {
      opacity: 0.5,
    },
    btnPressed: {
      opacity: 0.78,
    },
    syncWrap: {
      paddingHorizontal: 18,
      paddingTop: 10,
    },
    errorBanner: {
      marginHorizontal: 18,
      marginTop: 10,
      padding: 12,
      borderRadius: 10,
      backgroundColor: colors.dangerSurface,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    errorBannerText: {
      flex: 1,
      color: colors.dangerText,
      fontSize: 12,
      fontWeight: '600',
    },
    retryBtn: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 7,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    retryBtnText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    loadingState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
    },
    loadingText: {
      color: colors.textSecondary,
      fontSize: 13,
    },
    gridContent: {
      padding: 18,
    },
    grid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 14,
    },
    cardFull: {
      width: '100%',
    },
    cardHalf: {
      width: '48.5%',
    },
    cardThird: {
      width: '32%',
    },
  });
