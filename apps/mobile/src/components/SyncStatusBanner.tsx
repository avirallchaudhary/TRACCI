import type { TracciColors } from '@tracci/design-tokens';
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuthOptional } from '../auth/AuthContext.tsx';
import { useGoalWorkspace } from '../state/GoalWorkspaceContext';
import { useAppTheme } from '../theme/ThemeContext.tsx';

/**
 * Displays honest local vs. cloud sync status and explicit conflict resolution controls.
 */
export function SyncStatusBanner() {
  const auth = useAuthOptional();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const {
    syncStatus,
    pendingMutationCount,
    syncError,
    conflictGoalIds,
    legacyLocalGoalCount,
    migrationConflicts,
    syncNow,
    migrateLegacyLocalWorkspace,
    resolveConflict,
  } = useGoalWorkspace();

  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const isCloudAccount = auth?.status === 'authenticated' && auth.apiConfigured;

  const badgeTone =
    syncStatus === 'synced'
      ? styles.toneSuccess
      : syncStatus === 'conflict' || syncStatus === 'sync_failed'
        ? styles.toneDanger
        : syncStatus === 'pending_sync' || syncStatus === 'syncing'
          ? styles.toneWarning
          : styles.toneMuted;

  const label =
    syncStatus === 'synced'
      ? 'Synced'
      : syncStatus === 'syncing'
        ? 'Syncing…'
        : syncStatus === 'pending_sync'
          ? `Saved locally · ${pendingMutationCount} pending`
          : syncStatus === 'conflict'
            ? `Sync conflict (${conflictGoalIds.length})`
            : syncStatus === 'sync_failed'
              ? 'Sync paused'
              : auth?.status === 'local_guest'
                ? 'Guest Mode · Stored locally on this device'
                : 'Saved locally · cloud sync off';

  const handleSyncPress = async () => {
    setBusyAction(true);
    setFeedback(null);
    try {
      await syncNow();
    } finally {
      setBusyAction(false);
    }
  };

  const handleMigratePress = async () => {
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await migrateLegacyLocalWorkspace();
      if (!res.ok) {
        setFeedback(res.message);
      } else if (res.data.conflicts.length > 0) {
        setFeedback(
          `Imported ${res.data.importedGoalIds.length} goal(s); ${res.data.conflicts.length} already existed on the server.`,
        );
      } else {
        setFeedback(`Imported ${res.data.importedGoalIds.length} local goal(s) to your account.`);
      }
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <View style={styles.wrap}>
      <View style={[styles.row, badgeTone]}>
        <View style={styles.infoCol}>
          <Text style={styles.statusText}>{label}</Text>
          {!isCloudAccount && !syncError ? (
            <Text style={styles.errorSub}>
              Clearing app data or uninstalling will remove local goals and settings.
            </Text>
          ) : null}
          {syncError ? <Text style={styles.errorSub}>{syncError}</Text> : null}
          {feedback ? <Text style={styles.feedbackSub}>{feedback}</Text> : null}
        </View>

        {isCloudAccount ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sync workspace now"
            disabled={busyAction || syncStatus === 'syncing'}
            onPress={() => void handleSyncPress()}
            style={({ pressed }) => [styles.actionBtn, pressed && styles.pressed]}
          >
            <Text style={styles.actionText}>Sync</Text>
          </Pressable>
        ) : null}
      </View>

      {isCloudAccount && legacyLocalGoalCount > 0 ? (
        <View style={[styles.row, styles.toneInfo]}>
          <View style={styles.infoCol}>
            <Text style={styles.statusText}>
              {legacyLocalGoalCount} local goal{legacyLocalGoalCount === 1 ? '' : 's'} found on this
              device
            </Text>
            <Text style={styles.errorSub}>
              Import into your account without overwriting newer cloud goals.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={busyAction}
            onPress={() => void handleMigratePress()}
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
          >
            <Text style={styles.primaryBtnText}>Import</Text>
          </Pressable>
        </View>
      ) : null}

      {migrationConflicts.length > 0 ? (
        <View style={[styles.row, styles.toneWarning]}>
          <View style={styles.infoCol}>
            <Text style={styles.statusText}>
              {migrationConflicts.length} local goal(s) skipped
            </Text>
            <Text style={styles.errorSub}>
              Existing server copies were kept for:{' '}
              {migrationConflicts.map((c) => c.goalId).join(', ')}.
            </Text>
          </View>
        </View>
      ) : null}

      {conflictGoalIds.map((gid) => (
        <View key={gid} style={[styles.row, styles.toneDanger]}>
          <View style={styles.infoCol}>
            <Text style={styles.statusText}>Conflict on &quot;{gid}&quot;</Text>
            <Text style={styles.errorSub}>
              Updated on another device. Keep the server copy or save your offline edits separately.
            </Text>
          </View>
          <View style={styles.conflictBtns}>
            <Pressable
              accessibilityRole="button"
              disabled={busyAction}
              onPress={() => void resolveConflict(gid, 'keep_server')}
              style={styles.actionBtn}
            >
              <Text style={styles.actionText}>Keep Server</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busyAction}
              onPress={() => void resolveConflict(gid, 'keep_local_copy')}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Save Copy</Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    wrap: {
      gap: 8,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 9,
      borderRadius: 10,
      borderWidth: 1,
    },
    toneSuccess: {
      backgroundColor: colors.successSurface,
      borderColor: colors.successBorder,
    },
    toneWarning: {
      backgroundColor: colors.warningSurface,
      borderColor: colors.warningBorder,
    },
    toneDanger: {
      backgroundColor: colors.dangerSurface,
      borderColor: colors.dangerBorder,
    },
    toneInfo: {
      backgroundColor: colors.infoSurface,
      borderColor: colors.infoBorder,
    },
    toneMuted: {
      backgroundColor: colors.surfaceMuted,
      borderColor: colors.border,
    },
    infoCol: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    statusText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    errorSub: {
      color: colors.textSecondary,
      fontSize: 11,
      lineHeight: 15,
    },
    feedbackSub: {
      color: colors.accentText,
      fontSize: 11,
      lineHeight: 15,
    },
    actionBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
    },
    actionText: {
      color: colors.text,
      fontSize: 11,
      fontWeight: '700',
    },
    primaryBtn: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 7,
      backgroundColor: colors.primary,
    },
    primaryBtnText: {
      color: colors.textOnPrimary,
      fontSize: 11,
      fontWeight: '700',
    },
    conflictBtns: {
      flexDirection: 'row',
      gap: 6,
    },
    pressed: {
      opacity: 0.78,
    },
  });
