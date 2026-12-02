import type { TracciColors } from '@tracci/design-tokens';
import type { DeleteNodeOptions } from '@tracci/goal-engine';
import type {
  EngineError,
  GoalGraph,
  GoalId,
  NodeId,
  ValidationIssue,
} from '@tracci/shared-types';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import type { GoalCardSummary } from '../state/goalSummary.ts';
import {
  describeNodeDeletionImpact,
  formatEngineFailureMessage,
} from '../state/nodeBuilders.ts';
import type { RepositoryError } from '../storage/goalRepository.ts';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export type DeleteDialogMode = 'node' | 'main_goal';

export type DeleteMutationResult =
  | { ok: true }
  | {
      ok: false;
      error: EngineError | RepositoryError;
      issues?: readonly ValidationIssue[];
    };

export interface DeleteNodeDialogProps {
  visible: boolean;
  mode: DeleteDialogMode;
  graph?: GoalGraph | null;
  targetNodeId?: NodeId | null;
  goalSummary?: GoalCardSummary | null;
  isMutating?: boolean;
  sessionKey: string;
  onClose: () => void;
  onConfirmDeleteNode?: (
    nodeId: NodeId,
    options: DeleteNodeOptions,
  ) => Promise<DeleteMutationResult>;
  onConfirmDeleteMainGoal?: (goalId: GoalId) => Promise<DeleteMutationResult>;
  onDeleted: (mode: DeleteDialogMode, deletedId: string) => void;
}

interface DeleteDialogBodyProps {
  mode: DeleteDialogMode;
  graph: GoalGraph | null;
  targetNodeId: NodeId | null;
  goalSummary: GoalCardSummary | null;
  isMutating: boolean;
  onClose: () => void;
  onConfirmDeleteNode?: (
    nodeId: NodeId,
    options: DeleteNodeOptions,
  ) => Promise<DeleteMutationResult>;
  onConfirmDeleteMainGoal?: (goalId: GoalId) => Promise<DeleteMutationResult>;
  onDeleted: (mode: DeleteDialogMode, deletedId: string) => void;
  onSubmittingChange?: (submitting: boolean) => void;
}

function DeleteDialogBody({
  mode,
  graph,
  targetNodeId,
  goalSummary,
  isMutating,
  onClose,
  onConfirmDeleteNode,
  onConfirmDeleteMainGoal,
  onDeleted,
  onSubmittingChange,
}: DeleteDialogBodyProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [confirmCascadeOrErase, setConfirmCascadeOrErase] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      onSubmittingChange?.(false);
    };
  }, [onSubmittingChange]);

  const preview = useMemo(() => {
    if (mode !== 'node' || !graph || !targetNodeId) {
      return null;
    }
    return describeNodeDeletionImpact(graph, targetNodeId);
  }, [mode, graph, targetNodeId]);

  const busy = submitting || isMutating;

  if (mode === 'main_goal') {
    if (!goalSummary) {
      return null;
    }

    const handleConfirmGoalDelete = async () => {
      if (busy || !confirmCascadeOrErase || !onConfirmDeleteMainGoal) {
        return;
      }
      setErrorMessage(null);
      onSubmittingChange?.(true);
      setSubmitting(true);
      try {
        const res = await onConfirmDeleteMainGoal(goalSummary.goalId);
        if (!res.ok) {
          setErrorMessage(formatEngineFailureMessage(res));
          return;
        }
        onDeleted('main_goal', goalSummary.goalId);
      } finally {
        onSubmittingChange?.(false);
        setSubmitting(false);
      }
    };

    return (
      <View style={styles.dialog}>
        <View style={styles.dialogHeader}>
          <View style={styles.headerTextCol}>
            <Text style={styles.eyebrowDanger}>DELETE MAIN GOAL</Text>
            <Text numberOfLines={2} style={styles.dialogTitle}>
              Delete &ldquo;{goalSummary.title}&rdquo;?
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close delete goal dialog"
            disabled={busy}
            onPress={onClose}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
          >
            <Text style={styles.closeBtnText}>✕</Text>
          </Pressable>
        </View>

        {errorMessage ? (
          <View style={styles.pinnedErrorWrap}>
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          </View>
        ) : null}

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
        >
          <View style={styles.warningCard}>
            <Text style={styles.warningTitle}>Permanent Goal Tree Removal</Text>
            <Text style={styles.warningBody}>
              Deleting this Main Goal permanently removes its complete graph from
              workspace storage, including {goalSummary.milestoneCount} milestone
              {goalSummary.milestoneCount === 1 ? '' : 's'}, {goalSummary.taskCount}{' '}
              task{goalSummary.taskCount === 1 ? '' : 's'}, completion state (
              {goalSummary.progress.percentage}%), and any saved rejection history.
              Other independent Main Goals will not be affected.
            </Text>
          </View>

          <View style={styles.confirmBox}>
            <View style={styles.confirmTextCol}>
              <Text style={styles.confirmLabel}>
                I understand this Goal Tree will be permanently erased
              </Text>
              <Text style={styles.confirmHint}>
                There is no recycle bin or undo archive in local storage.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Confirm permanent main goal deletion"
              value={confirmCascadeOrErase}
              onValueChange={setConfirmCascadeOrErase}
              disabled={busy}
              trackColor={{ false: colors.border, true: colors.danger }}
              thumbColor={colors.text}
            />
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={onClose}
            style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
          >
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Confirm delete main goal ${goalSummary.title}`}
            disabled={busy || !confirmCascadeOrErase}
            onPress={() => void handleConfirmGoalDelete()}
            style={({ pressed }) => [
              styles.dangerBtn,
              (busy || !confirmCascadeOrErase) && styles.btnDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.dangerBtnText}>
              {busy ? 'Deleting…' : 'Delete Main Goal'}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!preview || !preview.impact.exists || !preview.targetNode) {
    return (
      <View style={styles.dialog}>
        <View style={styles.dialogHeader}>
          <Text style={styles.dialogTitle}>Node Not Found</Text>
        </View>
        <View style={styles.scrollContent}>
          <Text style={styles.warningBody}>
            This node is no longer present in the Goal Tree.
          </Text>
        </View>
        <View style={styles.footer}>
          <Pressable onPress={onClose} style={styles.cancelBtn}>
            <Text style={styles.cancelBtnText}>Close</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const { impact, targetNode, descendants, dependents, hasCascadeOrDetachImpact } =
    preview;
  const blockedByInvariant = !impact.canDeleteWithCascade;
  const requiresExplicitToggle = hasCascadeOrDetachImpact && !blockedByInvariant;
  const canConfirm =
    !blockedByInvariant && (!requiresExplicitToggle || confirmCascadeOrErase);

  const handleConfirmNodeDelete = async () => {
    if (busy || !canConfirm || !onConfirmDeleteNode) {
      return;
    }

    setErrorMessage(null);
    onSubmittingChange?.(true);
    setSubmitting(true);
    try {
      const res = await onConfirmDeleteNode(targetNode.id, {
        cascadeDescendants: descendants.length > 0,
        detachDependents: dependents.length > 0,
      });
      if (!res.ok) {
        setErrorMessage(formatEngineFailureMessage(res, graph ?? undefined));
        return;
      }
      onDeleted('node', targetNode.id);
    } finally {
      onSubmittingChange?.(false);
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.dialog}>
      <View style={styles.dialogHeader}>
        <View style={styles.headerTextCol}>
          <Text style={styles.eyebrowDanger}>
            {blockedByInvariant ? 'DELETION BLOCKED' : 'SAFE DELETE PREVIEW'}
          </Text>
          <Text numberOfLines={2} style={styles.dialogTitle}>
            Delete &ldquo;{targetNode.title}&rdquo;?
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close delete node dialog"
          disabled={busy}
          onPress={onClose}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
        >
          <Text style={styles.closeBtnText}>✕</Text>
        </Pressable>
      </View>

      {errorMessage ? (
        <View style={styles.pinnedErrorWrap}>
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={blockedByInvariant ? styles.blockedCard : styles.warningCard}>
          <Text style={styles.warningTitle}>
            {blockedByInvariant
              ? `Blocked by ${impact.blockedReasonCode ?? 'Domain Rule'}`
              : hasCascadeOrDetachImpact
                ? 'Impact Preview'
                : 'Confirm Permanent Deletion'}
          </Text>
          <Text style={styles.warningBody}>{preview.explanation}</Text>
        </View>

        {descendants.length > 0 ? (
          <View style={styles.impactSection}>
            <Text style={styles.impactLabel}>
              DESCENDANTS TO BE REMOVED ({descendants.length})
            </Text>
            {descendants.map((item) => (
              <View key={item.id} style={styles.impactRow}>
                <Text numberOfLines={1} style={styles.impactTitle}>
                  {item.title}
                </Text>
                <Text style={styles.impactKind}>{item.kind}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {dependents.length > 0 ? (
          <View style={styles.impactSection}>
            <Text style={styles.impactLabel}>
              DEPENDENT NODES TO UNLINK ({dependents.length})
            </Text>
            {dependents.map((item) => (
              <View key={item.id} style={styles.impactRow}>
                <Text numberOfLines={1} style={styles.impactTitle}>
                  {item.title}
                </Text>
                <Text style={styles.impactKind}>prerequisite removed</Text>
              </View>
            ))}
          </View>
        ) : null}

        {requiresExplicitToggle ? (
          <View style={styles.confirmBox}>
            <View style={styles.confirmTextCol}>
              <Text style={styles.confirmLabel}>
                Confirm cascade removal and prerequisite detachment
              </Text>
              <Text style={styles.confirmHint}>
                Required before deleting branches with children or dependent steps.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Confirm cascade deletion and detachment"
              value={confirmCascadeOrErase}
              onValueChange={setConfirmCascadeOrErase}
              disabled={busy}
              trackColor={{ false: colors.border, true: colors.danger }}
              thumbColor={colors.text}
            />
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={onClose}
          style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
        >
          <Text style={styles.cancelBtnText}>
            {blockedByInvariant ? 'Close' : 'Cancel'}
          </Text>
        </Pressable>
        {!blockedByInvariant ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Confirm delete ${targetNode.title}`}
            disabled={busy || !canConfirm}
            onPress={() => void handleConfirmNodeDelete()}
            style={({ pressed }) => [
              styles.dangerBtn,
              (busy || !canConfirm) && styles.btnDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.dangerBtnText}>
              {busy
                ? 'Deleting…'
                : hasCascadeOrDetachImpact
                  ? 'Delete & Apply Impact'
                  : 'Delete Node'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** Confirmation dialog showing deletion impact previews and preventing invalid deletes. */
export function DeleteNodeDialog({
  visible,
  mode,
  graph = null,
  targetNodeId = null,
  goalSummary = null,
  isMutating = false,
  sessionKey,
  onClose,
  onConfirmDeleteNode,
  onConfirmDeleteMainGoal,
  onDeleted,
}: DeleteNodeDialogProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const submittingRef = useRef(false);

  const handleSubmittingChange = useCallback((active: boolean) => {
    submittingRef.current = active;
  }, []);

  const handleRequestClose = useCallback(() => {
    if (isMutating || submittingRef.current) {
      return;
    }
    onClose();
  }, [isMutating, onClose]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleRequestClose}
    >
      <View style={styles.backdrop}>
        {visible ? (
          <DeleteDialogBody
            key={sessionKey}
            mode={mode}
            graph={graph}
            targetNodeId={targetNodeId}
            goalSummary={goalSummary}
            isMutating={isMutating}
            onClose={onClose}
            onConfirmDeleteNode={onConfirmDeleteNode}
            onConfirmDeleteMainGoal={onConfirmDeleteMainGoal}
            onDeleted={onDeleted}
            onSubmittingChange={handleSubmittingChange}
          />
        ) : null}
      </View>
    </Modal>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 16,
    },
    dialog: {
      width: '100%',
      maxWidth: 500,
      maxHeight: '88%',
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
    },
    dialogHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: 18,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    headerTextCol: {
      flex: 1,
      gap: 2,
    },
    eyebrowDanger: {
      color: colors.dangerText,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1.2,
    },
    dialogTitle: {
      color: colors.text,
      fontSize: 17,
      fontWeight: '700',
    },
    closeBtn: {
      width: 30,
      height: 30,
      borderRadius: 8,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtnText: {
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: '700',
    },
    pinnedErrorWrap: {
      paddingHorizontal: 18,
      paddingTop: 12,
      paddingBottom: 4,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    errorBanner: {
      backgroundColor: colors.dangerSurface,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 10,
      padding: 12,
    },
    errorText: {
      color: colors.dangerText,
      fontSize: 12,
      fontWeight: '600',
      lineHeight: 17,
    },
    scroll: {
      flexShrink: 1,
    },
    scrollContent: {
      padding: 18,
      gap: 12,
    },
    warningCard: {
      backgroundColor: colors.dangerSurface,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 12,
      padding: 14,
      gap: 6,
    },
    blockedCard: {
      backgroundColor: colors.warningSurface,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      borderRadius: 12,
      padding: 14,
      gap: 6,
    },
    warningTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
    },
    warningBody: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 19,
    },
    impactSection: {
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 12,
      gap: 6,
    },
    impactLabel: {
      color: colors.textDim,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1,
      marginBottom: 2,
    },
    impactRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      backgroundColor: colors.background,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    impactTitle: {
      flex: 1,
      color: colors.text,
      fontSize: 12.5,
      fontWeight: '600',
    },
    impactKind: {
      color: colors.textSecondary,
      fontSize: 11,
      fontWeight: '600',
    },
    confirmBox: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 12,
    },
    confirmTextCol: {
      flex: 1,
      gap: 2,
    },
    confirmLabel: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    confirmHint: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    footer: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 10,
      paddingHorizontal: 18,
      paddingVertical: 14,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    cancelBtn: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    cancelBtnText: {
      color: colors.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    dangerBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 9,
      backgroundColor: colors.danger,
    },
    dangerBtnText: {
      color: colors.textOnPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    btnDisabled: {
      opacity: 0.45,
    },
    pressed: {
      opacity: 0.78,
    },
  });
