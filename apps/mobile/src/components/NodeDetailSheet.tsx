import type { TracciCanvasTokens, TracciColors } from '@tracci/design-tokens';
import { calculateNodeProgress, getChildNodes } from '@tracci/goal-engine';
import type {
  EngineAction,
  EngineError,
  GoalGraph,
  GoalNodeKind,
  NodeId,
} from '@tracci/shared-types';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getValidNodeActions } from '../data/sampleGoalTree.ts';
import { getPrerequisiteCandidates } from '../state/nodeBuilders.ts';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export type NodeActionDispatchResult =
  | { ok: true }
  | { ok: false; error: Pick<EngineError, 'message'> };

export interface NodeDetailSheetProps {
  graph: GoalGraph;
  nodeId: NodeId;
  variant?: 'sidebar' | 'bottom';
  onClose: () => void;
  onSelectNode: (nodeId: NodeId) => void;
  onEditNode?: (nodeId: NodeId) => void;
  onAddTask?: (parentId: NodeId) => void;
  onAddMilestone?: (parentId: NodeId) => void;
  onDeleteNode?: (nodeId: NodeId) => void;
  onAddPrerequisite?: (
    nodeId: NodeId,
    prerequisiteId: NodeId,
  ) => NodeActionDispatchResult | Promise<NodeActionDispatchResult>;
  onRemovePrerequisite?: (
    nodeId: NodeId,
    prerequisiteId: NodeId,
  ) => NodeActionDispatchResult | Promise<NodeActionDispatchResult>;
  onExecuteAction: (
    nodeId: NodeId,
    action: EngineAction,
    rejectionReason?: string,
  ) => NodeActionDispatchResult | Promise<NodeActionDispatchResult>;
}

const KIND_DISPLAY: Record<GoalNodeKind, string> = {
  main_goal: 'Main Goal',
  milestone: 'Milestone',
  task: 'Task',
};

const ACTION_CONFIG: Record<
  EngineAction,
  { label: string; tone: 'primary' | 'accent' | 'success' | 'danger' | 'neutral' }
> = {
  start: { label: 'Start Work', tone: 'accent' },
  submit: { label: 'Submit for Review', tone: 'primary' },
  approve: { label: 'Approve', tone: 'success' },
  reject: { label: 'Reject', tone: 'danger' },
  complete: { label: 'Mark Complete', tone: 'success' },
  reopen: { label: 'Reopen', tone: 'neutral' },
};

/** Responsive inspector displaying node metadata, relationships, progress, and valid engine actions. */
export function NodeDetailSheet({
  graph,
  nodeId,
  variant = 'bottom',
  onClose,
  onSelectNode,
  onEditNode,
  onAddTask,
  onAddMilestone,
  onDeleteNode,
  onAddPrerequisite,
  onRemovePrerequisite,
  onExecuteAction,
}: NodeDetailSheetProps) {
  const insets = useSafeAreaInsets();
  const { colors, statusTokens, canvasTokens } = useAppTheme();
  const styles = useMemo(
    () => createStyles(colors, canvasTokens),
    [colors, canvasTokens],
  );
  const node = Object.hasOwn(graph.nodes, nodeId) ? graph.nodes[nodeId] : undefined;

  const [formState, setFormState] = useState<{
    nodeId: NodeId;
    rejecting: boolean;
    rejectionInput: string;
    errorMessage: string | null;
    addingPrereq: boolean;
    prereqBusy: boolean;
    prereqError: string | null;
  }>({
    nodeId,
    rejecting: false,
    rejectionInput: '',
    errorMessage: null,
    addingPrereq: false,
    prereqBusy: false,
    prereqError: null,
  });

  const rejecting = formState.nodeId === nodeId ? formState.rejecting : false;
  const rejectionInput = formState.nodeId === nodeId ? formState.rejectionInput : '';
  const errorMessage = formState.nodeId === nodeId ? formState.errorMessage : null;
  const addingPrereq = formState.nodeId === nodeId ? formState.addingPrereq : false;
  const prereqBusy = formState.nodeId === nodeId ? formState.prereqBusy : false;
  const prereqError = formState.nodeId === nodeId ? formState.prereqError : null;

  const setRejecting = (next: boolean) =>
    setFormState((prev) => ({
      nodeId,
      rejecting: next,
      rejectionInput: prev.nodeId === nodeId ? prev.rejectionInput : '',
      errorMessage: prev.nodeId === nodeId ? prev.errorMessage : null,
      addingPrereq: prev.nodeId === nodeId ? prev.addingPrereq : false,
      prereqBusy: false,
      prereqError: prev.nodeId === nodeId ? prev.prereqError : null,
    }));

  const setRejectionInput = (next: string) =>
    setFormState((prev) => ({
      nodeId,
      rejecting: prev.nodeId === nodeId ? prev.rejecting : true,
      rejectionInput: next,
      errorMessage: prev.nodeId === nodeId ? prev.errorMessage : null,
      addingPrereq: prev.nodeId === nodeId ? prev.addingPrereq : false,
      prereqBusy: false,
      prereqError: prev.nodeId === nodeId ? prev.prereqError : null,
    }));

  const setErrorMessage = (next: string | null) =>
    setFormState((prev) => ({
      nodeId,
      rejecting: prev.nodeId === nodeId ? prev.rejecting : false,
      rejectionInput: prev.nodeId === nodeId ? prev.rejectionInput : '',
      errorMessage: next,
      addingPrereq: prev.nodeId === nodeId ? prev.addingPrereq : false,
      prereqBusy: false,
      prereqError: prev.nodeId === nodeId ? prev.prereqError : null,
    }));

  const setAddingPrereq = (next: boolean) =>
    setFormState((prev) => ({
      nodeId,
      rejecting: prev.nodeId === nodeId ? prev.rejecting : false,
      rejectionInput: prev.nodeId === nodeId ? prev.rejectionInput : '',
      errorMessage: prev.nodeId === nodeId ? prev.errorMessage : null,
      addingPrereq: next,
      prereqBusy: false,
      prereqError: null,
    }));

  const setPrereqState = (busy: boolean, err: string | null, open = addingPrereq) =>
    setFormState((prev) => ({
      nodeId,
      rejecting: prev.nodeId === nodeId ? prev.rejecting : false,
      rejectionInput: prev.nodeId === nodeId ? prev.rejectionInput : '',
      errorMessage: prev.nodeId === nodeId ? prev.errorMessage : null,
      addingPrereq: open,
      prereqBusy: busy,
      prereqError: err,
    }));

  const progress = useMemo(
    () => (node ? calculateNodeProgress(graph, node.id) : null),
    [graph, node],
  );

  const children = useMemo(
    () => (node ? getChildNodes(graph, node.id) : []),
    [graph, node],
  );

  const validActions = useMemo(
    () => (node ? getValidNodeActions(graph, node.id) : []),
    [graph, node],
  );

  const prerequisiteCandidates = useMemo(
    () => (node ? getPrerequisiteCandidates(graph, node.id) : []),
    [graph, node],
  );

  if (!node || !progress) {
    return null;
  }

  const token = statusTokens[node.status];
  const parentNode = node.parentId ? graph.nodes[node.parentId] ?? null : null;
  const prerequisites = node.prerequisiteIds
    .map((id) => graph.nodes[id])
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const incompletePrereqs = prerequisites.filter((p) => p.status !== 'completed');
  const isParent = node.kind === 'main_goal' || node.kind === 'milestone';
  const isSidebar = variant === 'sidebar';

  const handleActionPress = async (action: EngineAction) => {
    setErrorMessage(null);
    if (action === 'reject') {
      setRejecting(true);
      return;
    }

    const result = await onExecuteAction(node.id, action);
    if (!result.ok) {
      setErrorMessage(result.error.message);
    }
  };

  const handleConfirmReject = async () => {
    const trimmed = rejectionInput.trim();
    if (trimmed.length === 0) {
      setErrorMessage('Please enter a non-empty rejection reason.');
      return;
    }

    const result = await onExecuteAction(node.id, 'reject', trimmed);
    if (!result.ok) {
      setErrorMessage(result.error.message);
      return;
    }

    setRejecting(false);
    setRejectionInput('');
    setErrorMessage(null);
  };

  const handleSelectPrerequisiteCandidate = async (prereqId: NodeId) => {
    if (!onAddPrerequisite || prereqBusy) {
      return;
    }
    setPrereqState(true, null, true);
    const result = await onAddPrerequisite(node.id, prereqId);
    if (!result.ok) {
      setPrereqState(false, result.error.message, true);
      return;
    }
    setPrereqState(false, null, false);
  };

  const handleRemovePrerequisitePress = async (prereqId: NodeId) => {
    if (!onRemovePrerequisite || prereqBusy) {
      return;
    }
    setPrereqState(true, null, addingPrereq);
    const result = await onRemovePrerequisite(node.id, prereqId);
    if (!result.ok) {
      setPrereqState(false, result.error.message, addingPrereq);
      return;
    }
    setPrereqState(false, null, addingPrereq);
  };

  const noActionReason =
    node.status === 'locked'
      ? incompletePrereqs.length > 0
        ? `Locked until ${incompletePrereqs.map((p) => `"${p.title}"`).join(', ')} complete.`
        : 'Locked until its parent branch and prerequisites unlock.'
      : isParent
        ? node.requiresApproval
          ? 'Advances to Submitted automatically once all required children complete.'
          : 'Completes automatically once all required children finish.'
        : 'No lifecycle transitions are available in this state.';

  return (
    <View
      style={[
        styles.basePanel,
        isSidebar
          ? styles.sidebarPanel
          : [
              styles.bottomSheet,
              { paddingBottom: Math.max(insets.bottom, 10) + 4 },
            ],
      ]}
    >
      <View style={styles.header}>
        <View style={styles.badgeRow}>
          <View
            style={[
              styles.pill,
              { backgroundColor: token.badgeBackground },
            ]}
          >
            <Text style={[styles.pillText, { color: token.badgeText }]}>
              {token.label}
            </Text>
          </View>
          <View style={styles.metaPill}>
            <Text style={styles.metaPillText}>{KIND_DISPLAY[node.kind]}</Text>
          </View>
          <View style={styles.metaPill}>
            <Text style={styles.metaPillText}>
              {node.isRequired ? 'Required' : 'Optional'}
            </Text>
          </View>
          <View style={styles.metaPill}>
            <Text style={styles.metaPillText}>
              {node.requiresApproval ? 'Approval Gate' : 'Direct Complete'}
            </Text>
          </View>
          {node.priority ? (
            <View style={styles.priorityPill}>
              <Text style={styles.priorityPillText}>
                {node.priority.toUpperCase()}
              </Text>
            </View>
          ) : null}
          {node.deadline ? (
            <View style={styles.deadlinePill}>
              <Text style={styles.deadlinePillText}>Due {node.deadline}</Text>
            </View>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close node inspector"
          onPress={onClose}
          hitSlop={8}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
        >
          <Text style={styles.closeBtnText}>✕</Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={isSidebar}
      >
        <Text style={styles.title}>{node.title}</Text>
        {node.description ? (
          <Text style={styles.description}>{node.description}</Text>
        ) : null}

        {/* Derived progress */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionLabel}>DERIVED PROGRESS</Text>
            <Text style={styles.sectionValue}>
              {progress.percentage}%{' '}
              {isParent
                ? `(${progress.completedRequiredChildren}/${progress.totalRequiredChildren} required)`
                : node.status === 'completed'
                  ? '(Done)'
                  : '(Incomplete)'}
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${progress.percentage}%`, backgroundColor: token.accent },
              ]}
            />
          </View>
        </View>

        {/* Structure & editing actions */}
        {onEditNode || onDeleteNode || (isParent && (onAddTask || onAddMilestone)) ? (
          <View style={styles.rowBlock}>
            <Text style={styles.sectionLabel}>NODE STRUCTURE</Text>
            <View style={styles.actionRow}>
              {onEditNode ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${node.title}`}
                  onPress={() => onEditNode(node.id)}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.toneNeutral,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.actionBtnText}>Edit</Text>
                </Pressable>
              ) : null}
              {isParent && onAddTask ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Add task under ${node.title}`}
                  onPress={() => onAddTask(node.id)}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.toneAccent,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.actionBtnText}>+ Task</Text>
                </Pressable>
              ) : null}
              {isParent && onAddMilestone ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Add milestone under ${node.title}`}
                  onPress={() => onAddMilestone(node.id)}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.tonePrimary,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.actionBtnText}>+ Milestone</Text>
                </Pressable>
              ) : null}
              {onDeleteNode ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${node.title}`}
                  onPress={() => onDeleteNode(node.id)}
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.toneDanger,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.actionBtnText}>Delete</Text>
                </Pressable>
              ) : null}
            </View>
            {node.kind === 'task' ? (
              <Text style={styles.mutedText}>
                Tasks are leaf execution steps. Add a Milestone branch to organize nested steps.
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Valid Goal Engine actions placed high for quick access */}
        <View style={styles.rowBlock}>
          <Text style={styles.sectionLabel}>AVAILABLE ACTIONS</Text>
          {validActions.length > 0 ? (
            <View style={styles.actionRow}>
              {validActions.map((action) => {
                const cfg = ACTION_CONFIG[action];
                return (
                  <Pressable
                    key={action}
                    accessibilityRole="button"
                    accessibilityLabel={`${cfg.label} ${node.title}`}
                    onPress={() => handleActionPress(action)}
                    style={({ pressed }) => [
                      styles.actionBtn,
                      cfg.tone === 'accent' && styles.toneAccent,
                      cfg.tone === 'primary' && styles.tonePrimary,
                      cfg.tone === 'success' && styles.toneSuccess,
                      cfg.tone === 'danger' && styles.toneDanger,
                      cfg.tone === 'neutral' && styles.toneNeutral,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.actionBtnText}>{cfg.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <Text style={styles.mutedText}>{noActionReason}</Text>
          )}
        </View>

        {/* Validation / transition error banner */}
        {errorMessage ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{errorMessage}</Text>
          </View>
        ) : null}

        {/* Inline rejection reason prompt */}
        {rejecting ? (
          <View style={styles.rejectPrompt}>
            <Text style={styles.sectionLabel}>REJECTION REASON</Text>
            <TextInput
              value={rejectionInput}
              onChangeText={setRejectionInput}
              placeholder="Explain what needs rework before approval..."
              placeholderTextColor={colors.textDim}
              multiline
              style={styles.rejectInput}
            />
            <View style={styles.rejectActions}>
              <Pressable
                onPress={() => {
                  setRejecting(false);
                  setErrorMessage(null);
                }}
                style={({ pressed }) => [
                  styles.actionBtn,
                  styles.toneNeutral,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.actionBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleConfirmReject}
                style={({ pressed }) => [
                  styles.actionBtn,
                  styles.toneDanger,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.actionBtnText}>Confirm Reject</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Preserved rejection details */}
        {node.rejectionReason || (node.rejectionHistory && node.rejectionHistory.length > 0) ? (
          <View style={styles.rejectionCard}>
            <Text style={styles.rejectionLabel}>REJECTION RECORD</Text>
            {node.rejectionReason ? (
              <Text style={styles.rejectionCurrent}>
                Latest: {node.rejectionReason}
              </Text>
            ) : null}
            {node.rejectionHistory && node.rejectionHistory.length > 0 ? (
              <View style={styles.historyList}>
                {node.rejectionHistory.map((item, idx) => (
                  <Text key={`${idx}-${item}`} style={styles.historyItem}>
                    #{idx + 1}: {item}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Parent information */}
        <View style={styles.rowBlock}>
          <Text style={styles.sectionLabel}>PARENT</Text>
          {parentNode ? (
            <Pressable
              onPress={() => onSelectNode(parentNode.id)}
              style={({ pressed }) => [
                styles.linkRow,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.linkRowTitle} numberOfLines={1}>
                {parentNode.title}
              </Text>
              <Text
                style={[
                  styles.inlineStatus,
                  { color: statusTokens[parentNode.status].badgeText },
                ]}
              >
                {statusTokens[parentNode.status].label}
              </Text>
            </Pressable>
          ) : (
            <Text style={styles.mutedText}>Root Main Goal</Text>
          )}
        </View>

        {/* Child information */}
        {children.length > 0 ? (
          <View style={styles.rowBlock}>
            <Text style={styles.sectionLabel}>
              CHILDREN ({children.filter((c) => c.status === 'completed').length}/
              {children.length} completed)
            </Text>
            <View style={styles.listStack}>
              {children.map((child) => {
                const childToken = statusTokens[child.status];
                return (
                  <Pressable
                    key={child.id}
                    onPress={() => onSelectNode(child.id)}
                    style={({ pressed }) => [
                      styles.linkRow,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.linkRowTitle} numberOfLines={1}>
                      {child.title}
                      {!child.isRequired ? ' (Optional)' : ''}
                    </Text>
                    <Text
                      style={[styles.inlineStatus, { color: childToken.badgeText }]}
                    >
                      {childToken.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {/* Prerequisites */}
        {prerequisites.length > 0 || onAddPrerequisite ? (
          <View style={styles.rowBlock}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionLabel}>
                PREREQUISITES (
                {prerequisites.filter((p) => p.status === 'completed').length}/
                {prerequisites.length} met)
              </Text>
              {onAddPrerequisite ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    addingPrereq ? 'Close prerequisite picker' : `Add prerequisite to ${node.title}`
                  }
                  disabled={prereqBusy}
                  onPress={() => setAddingPrereq(!addingPrereq)}
                  style={({ pressed }) => [
                    styles.inlineActionBtn,
                    addingPrereq && styles.inlineActionBtnActive,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.inlineActionBtnText}>
                    {addingPrereq ? 'Close Picker' : '+ Add Prerequisite'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {prereqError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorBannerText}>{prereqError}</Text>
              </View>
            ) : null}

            {prerequisites.length > 0 ? (
              <View style={styles.listStack}>
                {prerequisites.map((prereq) => {
                  const prereqToken = statusTokens[prereq.status];
                  return (
                    <View key={prereq.id} style={styles.prereqRow}>
                      <Pressable
                        onPress={() => onSelectNode(prereq.id)}
                        style={({ pressed }) => [
                          styles.prereqMainLink,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.linkRowTitle} numberOfLines={1}>
                          {prereq.title}
                        </Text>
                        <Text
                          style={[styles.inlineStatus, { color: prereqToken.badgeText }]}
                        >
                          {prereqToken.label}
                        </Text>
                      </Pressable>
                      {onRemovePrerequisite ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Remove prerequisite ${prereq.title}`}
                          disabled={prereqBusy}
                          onPress={() => void handleRemovePrerequisitePress(prereq.id)}
                          style={({ pressed }) => [
                            styles.removePrereqBtn,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text style={styles.removePrereqBtnText}>Remove</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={styles.mutedText}>No prerequisites assigned.</Text>
            )}

            {addingPrereq ? (
              <View style={styles.prereqPickerCard}>
                <Text style={styles.sectionLabel}>SELECT SAME-GOAL PREREQUISITE</Text>
                {prerequisiteCandidates.length === 0 ? (
                  <Text style={styles.mutedText}>
                    No additional eligible nodes exist inside this Goal Tree.
                  </Text>
                ) : (
                  <View style={styles.listStack}>
                    {prerequisiteCandidates.map((candidate) => {
                      const candidateToken = statusTokens[candidate.status];
                      return (
                        <Pressable
                          key={candidate.id}
                          accessibilityRole="button"
                          accessibilityLabel={`Require ${candidate.title}`}
                          disabled={prereqBusy}
                          onPress={() => void handleSelectPrerequisiteCandidate(candidate.id)}
                          style={({ pressed }) => [
                            styles.candidateRow,
                            pressed && styles.pressed,
                          ]}
                        >
                          <View style={styles.candidateTextCol}>
                            <Text numberOfLines={1} style={styles.linkRowTitle}>
                              {candidate.title}
                            </Text>
                            <Text style={styles.candidateMeta}>
                              {KIND_DISPLAY[candidate.kind]} · {candidateToken.label}
                            </Text>
                          </View>
                          <Text style={styles.candidateAddText}>+ Link</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: TracciColors, canvasTokens: TracciCanvasTokens) =>
  StyleSheet.create({
    basePanel: {
      backgroundColor: colors.surface,
      paddingHorizontal: 14,
      paddingTop: 12,
    },
    sidebarPanel: {
      width: 340,
      borderLeftWidth: 1,
      borderLeftColor: colors.border,
      paddingBottom: 14,
    },
    bottomSheet: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      maxHeight: '46%',
      borderTopWidth: 1,
      borderTopColor: colors.border,
      borderTopLeftRadius: 16,
      borderTopRightRadius: 16,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 8,
    },
    badgeRow: {
      flex: 1,
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 5,
    },
    pill: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
    },
    pillText: {
      fontSize: 11,
      fontWeight: '700',
    },
    metaPill: {
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 6,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    metaPillText: {
      color: colors.textSecondary,
      fontSize: 10,
      fontWeight: '600',
    },
    priorityPill: {
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 6,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
    },
    priorityPillText: {
      color: colors.primaryText,
      fontSize: 10,
      fontWeight: '700',
    },
    deadlinePill: {
      paddingHorizontal: 7,
      paddingVertical: 3,
      borderRadius: 6,
      backgroundColor: colors.accentSoft,
      borderWidth: 1,
      borderColor: colors.accent,
    },
    deadlinePillText: {
      color: colors.accentText,
      fontSize: 10,
      fontWeight: '700',
    },
    closeBtn: {
      width: 28,
      height: 28,
      borderRadius: 8,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    closeBtnText: {
      color: colors.textSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    scroll: {
      flex: 1,
    },
    scrollContent: {
      gap: 11,
      paddingBottom: 8,
    },
    title: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    description: {
      color: colors.textSecondary,
      fontSize: 12.5,
      lineHeight: 18,
    },
    sectionCard: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
      gap: 6,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    sectionLabel: {
      color: colors.textDim,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.9,
    },
    sectionValue: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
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
    rowBlock: {
      gap: 6,
    },
    listStack: {
      gap: 5,
    },
    linkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      backgroundColor: colors.surfaceMuted,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    linkRowTitle: {
      flex: 1,
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
    },
    inlineStatus: {
      fontSize: 11,
      fontWeight: '700',
    },
    mutedText: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    rejectionCard: {
      backgroundColor: colors.dangerSurface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      padding: 10,
      gap: 4,
    },
    rejectionLabel: {
      color: colors.dangerText,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.9,
    },
    rejectionCurrent: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '600',
    },
    historyList: {
      marginTop: 2,
      gap: 2,
    },
    historyItem: {
      color: colors.textSecondary,
      fontSize: 11,
    },
    errorBanner: {
      backgroundColor: colors.dangerSurface,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    errorBannerText: {
      color: colors.dangerText,
      fontSize: 12,
      fontWeight: '600',
    },
    rejectPrompt: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.danger,
      padding: 10,
      gap: 8,
    },
    rejectInput: {
      minHeight: 54,
      color: colors.text,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 13,
      textAlignVertical: 'top',
    },
    rejectActions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: 8,
    },
    actionRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 8,
    },
    actionBtn: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderRadius: 8,
      borderWidth: 1,
    },
    toneAccent: {
      backgroundColor: colors.accentSoft,
      borderColor: colors.accent,
    },
    tonePrimary: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primaryBorder,
    },
    toneSuccess: {
      backgroundColor: colors.successSurface,
      borderColor: colors.successBorder,
    },
    toneDanger: {
      backgroundColor: colors.dangerSurface,
      borderColor: colors.dangerBorder,
    },
    toneNeutral: {
      backgroundColor: colors.surfaceMuted,
      borderColor: colors.border,
    },
    actionBtnText: {
      color: colors.text,
      fontSize: 12,
      fontWeight: '700',
    },
    inlineActionBtn: {
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    inlineActionBtnActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    inlineActionBtnText: {
      color: colors.accentText,
      fontSize: 11,
      fontWeight: '700',
    },
    prereqRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    prereqMainLink: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      backgroundColor: colors.surfaceMuted,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    removePrereqBtn: {
      paddingHorizontal: 9,
      paddingVertical: 7,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      backgroundColor: colors.dangerSurface,
    },
    removePrereqBtnText: {
      color: colors.dangerText,
      fontSize: 11,
      fontWeight: '700',
    },
    prereqPickerCard: {
      backgroundColor: colors.background,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
      gap: 8,
      marginTop: 2,
    },
    candidateRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      backgroundColor: colors.surfaceMuted,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 10,
      paddingVertical: 7,
    },
    candidateTextCol: {
      flex: 1,
      gap: 1,
    },
    candidateMeta: {
      color: colors.textDim,
      fontSize: 10.5,
    },
    candidateAddText: {
      color: colors.accentText,
      fontSize: 11.5,
      fontWeight: '700',
    },
    pressed: {
      opacity: 0.78,
    },
  });
