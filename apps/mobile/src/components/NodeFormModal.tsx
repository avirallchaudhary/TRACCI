import type { TracciColors } from '@tracci/design-tokens';
import type {
  GoalGraph,
  GoalId,
  GoalNode,
  GoalPriority,
  NodeId,
} from '@tracci/shared-types';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useGoalWorkspace } from '../state/GoalWorkspaceContext';
import {
  buildMilestoneSubtreeInput,
  buildTaskNodeInput,
  buildUpdateNodePatch,
  formatEngineFailureMessage,
  getValidParentCandidates,
  parseSiblingOrderInput,
} from '../state/nodeBuilders.ts';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export type NodeFormMode = 'add_task' | 'add_milestone' | 'edit';

export interface NodeFormModalProps {
  visible: boolean;
  goalId: GoalId;
  graph: GoalGraph;
  mode: NodeFormMode;
  initialParentId: NodeId;
  editNode: GoalNode | null;
  sessionKey: string;
  onClose: () => void;
  onSaved: (selectedNodeId: NodeId) => void;
}

const PRIORITY_OPTIONS: readonly { label: string; value: GoalPriority | null }[] = [
  { label: 'None', value: null },
  { label: 'Low', value: 'low' },
  { label: 'Medium', value: 'medium' },
  { label: 'High', value: 'high' },
  { label: 'Critical', value: 'critical' },
];

interface NodeFormBodyProps {
  goalId: GoalId;
  graph: GoalGraph;
  initialMode: NodeFormMode;
  initialParentId: NodeId;
  editNode: GoalNode | null;
  onClose: () => void;
  onSaved: (selectedNodeId: NodeId) => void;
  onSubmittingChange?: (submitting: boolean) => void;
}

function NodeFormBody({
  goalId,
  graph,
  initialMode,
  initialParentId,
  editNode,
  onClose,
  onSaved,
  onSubmittingChange,
}: NodeFormBodyProps) {
  const { addGoalNode, addGoalSubtree, updateGoalNode, isMutating } =
    useGoalWorkspace();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const isEdit = initialMode === 'edit' && editNode !== null;
  const [addKind, setAddKind] = useState<'task' | 'milestone'>(
    initialMode === 'add_milestone' ? 'milestone' : 'task',
  );

  const parentCandidates = useMemo(
    () => getValidParentCandidates(graph),
    [graph],
  );

  const [selectedParentId, setSelectedParentId] = useState<NodeId>(() => {
    if (parentCandidates.some((c) => c.id === initialParentId)) {
      return initialParentId;
    }
    return parentCandidates[0]?.id ?? initialParentId;
  });

  const [title, setTitle] = useState(editNode ? editNode.title : '');
  const [description, setDescription] = useState(editNode?.description ?? '');
  const [priority, setPriority] = useState<GoalPriority | null>(
    editNode?.priority ?? null,
  );
  const [deadline, setDeadline] = useState(editNode?.deadline ?? '');
  const [isRequired, setIsRequired] = useState(
    editNode ? editNode.isRequired : true,
  );
  const [requiresApproval, setRequiresApproval] = useState(
    editNode ? editNode.requiresApproval : false,
  );
  const [orderText, setOrderText] = useState(
    editNode ? String(editNode.order) : '0',
  );

  // Starter task state used strictly when adding a new Milestone branch.
  const [starterTaskTitle, setStarterTaskTitle] = useState('');
  const [starterTaskDesc, setStarterTaskDesc] = useState('');
  const [starterTaskPriority, setStarterTaskPriority] =
    useState<GoalPriority | null>(null);
  const [starterTaskDeadline, setStarterTaskDeadline] = useState('');
  const [starterTaskApproval, setStarterTaskApproval] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      onSubmittingChange?.(false);
    };
  }, [onSubmittingChange]);

  const busy = submitting || isMutating;
  const activeKind: 'main_goal' | 'milestone' | 'task' = isEdit
    ? editNode.kind
    : addKind;
  const showNonRootControls = !isEdit || editNode.kind !== 'main_goal';

  const handleStepOrder = (delta: number) => {
    if (busy) return;
    const current = parseSiblingOrderInput(orderText);
    const next = Number.isNaN(current) ? 0 : Math.max(0, current + delta);
    setOrderText(String(next));
  };

  const handleSubmit = async () => {
    if (busy) {
      return;
    }

    setErrorMessage(null);
    onSubmittingChange?.(true);
    setSubmitting(true);

    try {
      if (isEdit) {
        const patch = buildUpdateNodePatch(editNode, {
          title,
          description,
          priority,
          deadline,
          ...(editNode.kind !== 'main_goal'
            ? { isRequired, order: orderText }
            : {}),
          requiresApproval,
        });

        const res = await updateGoalNode(goalId, editNode.id, patch);
        if (!res.ok) {
          setErrorMessage(
            formatEngineFailureMessage(res, graph, {
              prefixLabels: {
                mainGoal: 'Main Goal',
                milestone: 'Milestone',
                task: 'Task',
              },
            }),
          );
          return;
        }
        onSaved(editNode.id);
        return;
      }

      if (addKind === 'milestone') {
        const subtree = buildMilestoneSubtreeInput(graph, {
          parentId: selectedParentId,
          title,
          description,
          priority,
          deadline,
          isRequired,
          requiresApproval,
          starterTask: {
            title: starterTaskTitle,
            description: starterTaskDesc,
            priority: starterTaskPriority,
            deadline: starterTaskDeadline,
            requiresApproval: starterTaskApproval,
          },
        });
        if (!subtree) {
          setErrorMessage('Goal root could not be resolved for adding this milestone.');
          return;
        }

        const res = await addGoalSubtree(goalId, selectedParentId, subtree);
        if (!res.ok) {
          setErrorMessage(
            formatEngineFailureMessage(res, graph, {
              prefixLabels: {
                mainGoal: 'Main Goal',
                milestone: 'Milestone',
                task: 'Starter Task',
              },
            }),
          );
          return;
        }
        onSaved(subtree.id);
        return;
      }

      const taskInput = buildTaskNodeInput(graph, {
        parentId: selectedParentId,
        title,
        description,
        priority,
        deadline,
        isRequired,
        requiresApproval,
      });
      if (!taskInput) {
        setErrorMessage('Goal root could not be resolved for adding this task.');
        return;
      }

      const res = await addGoalNode(goalId, taskInput);
      if (!res.ok) {
        setErrorMessage(
          formatEngineFailureMessage(res, graph, {
            prefixLabels: {
              mainGoal: 'Main Goal',
              milestone: 'Milestone',
              task: 'Task',
            },
          }),
        );
        return;
      }
      onSaved(taskInput.id);
    } finally {
      onSubmittingChange?.(false);
      setSubmitting(false);
    }
  };

  const eyebrow = isEdit
    ? `EDIT ${editNode.kind === 'main_goal' ? 'MAIN GOAL' : editNode.kind.toUpperCase()}`
    : addKind === 'milestone'
      ? 'ADD MILESTONE BRANCH'
      : 'ADD TASK';

  const heading = isEdit
    ? `Edit "${editNode.title}"`
    : addKind === 'milestone'
      ? 'New Milestone Branch'
      : 'New Task';

  return (
    <View style={styles.dialog}>
      <View style={styles.dialogHeader}>
        <View style={styles.headerTextCol}>
          <Text style={styles.eyebrow}>{eyebrow}</Text>
          <Text numberOfLines={1} style={styles.dialogTitle}>
            {heading}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close node form modal"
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
        keyboardShouldPersistTaps="handled"
      >
        {!isEdit ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>NODE TYPE</Text>
            <View style={styles.segmentRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create task node"
                disabled={busy}
                onPress={() => {
                  setAddKind('task');
                  setErrorMessage(null);
                }}
                style={[
                  styles.segmentBtn,
                  addKind === 'task' && styles.segmentBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    addKind === 'task' && styles.segmentTextActive,
                  ]}
                >
                  Task (Action Step)
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Create milestone branch"
                disabled={busy}
                onPress={() => {
                  setAddKind('milestone');
                  setErrorMessage(null);
                }}
                style={[
                  styles.segmentBtn,
                  addKind === 'milestone' && styles.segmentBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    addKind === 'milestone' && styles.segmentTextActive,
                  ]}
                >
                  Milestone Branch
                </Text>
              </Pressable>
            </View>
            <Text style={styles.sectionHint}>
              {addKind === 'milestone'
                ? 'Milestones organize nested Milestones or Tasks and require at least one required starter Task.'
                : 'Tasks are leaf execution steps under your Main Goal or a Milestone branch.'}
            </Text>

            <Text style={styles.fieldLabel}>Parent Container *</Text>
            <View style={styles.parentList}>
              {parentCandidates.map((candidate) => {
                const selected = candidate.id === selectedParentId;
                const indentPrefix =
                  candidate.depth > 0
                    ? `${'  '.repeat(candidate.depth - 1)}↳ `
                    : '';
                return (
                  <Pressable
                    key={candidate.id}
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => setSelectedParentId(candidate.id)}
                    style={[
                      styles.parentRow,
                      selected && styles.parentRowSelected,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.parentRowTitle,
                        selected && styles.parentRowTitleSelected,
                      ]}
                    >
                      {indentPrefix}
                      {candidate.title}
                    </Text>
                    <Text style={styles.parentRowKind}>
                      {candidate.kind === 'main_goal' ? 'Main Goal' : 'Milestone'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            {activeKind === 'main_goal'
              ? 'MAIN GOAL DETAILS'
              : activeKind === 'milestone'
                ? 'MILESTONE DETAILS'
                : 'TASK DETAILS'}
          </Text>

          <Text style={styles.fieldLabel}>Title *</Text>
          <TextInput
            value={title}
            onChangeText={setTitle}
            editable={!busy}
            placeholder={
              activeKind === 'milestone'
                ? 'e.g., Phase 2: Verification'
                : 'e.g., Implement edge-case tests'
            }
            placeholderTextColor={colors.textDim}
            style={styles.input}
          />

          <Text style={styles.fieldLabel}>Description</Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            editable={!busy}
            multiline
            placeholder={
              isEdit
                ? 'Leave empty to clear description...'
                : 'Optional scope or acceptance notes...'
            }
            placeholderTextColor={colors.textDim}
            style={[styles.input, styles.multilineInput]}
          />

          <Text style={styles.fieldLabel}>Priority</Text>
          <View style={styles.pillRow}>
            {PRIORITY_OPTIONS.map((opt) => {
              const active = priority === opt.value;
              return (
                <Pressable
                  key={`node-prio-${opt.label}`}
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => setPriority(opt.value)}
                  style={[styles.optionPill, active && styles.optionPillActive]}
                >
                  <Text
                    style={[
                      styles.optionPillText,
                      active && styles.optionPillTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.fieldLabel}>Deadline (Optional, YYYY-MM-DD)</Text>
          <TextInput
            value={deadline}
            onChangeText={setDeadline}
            editable={!busy}
            autoCapitalize="none"
            placeholder={isEdit ? 'YYYY-MM-DD (leave empty to clear)' : 'YYYY-MM-DD'}
            placeholderTextColor={colors.textDim}
            style={styles.input}
          />

          {isEdit && editNode.kind !== 'main_goal' ? (
            <View style={styles.orderBlock}>
              <Text style={styles.fieldLabel}>Sibling Order (0+)</Text>
              <View style={styles.orderRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease sibling order"
                  disabled={busy}
                  onPress={() => handleStepOrder(-1)}
                  style={({ pressed }) => [styles.orderStepBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.orderStepText}>−</Text>
                </Pressable>
                <TextInput
                  value={orderText}
                  onChangeText={setOrderText}
                  editable={!busy}
                  keyboardType="number-pad"
                  style={[styles.input, styles.orderInput]}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase sibling order"
                  disabled={busy}
                  onPress={() => handleStepOrder(1)}
                  style={({ pressed }) => [styles.orderStepBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.orderStepText}>+</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {showNonRootControls ? (
            <View style={styles.switchRow}>
              <View style={styles.switchTextCol}>
                <Text style={styles.switchTitle}>Required for Parent</Text>
                <Text style={styles.switchHint}>
                  Parent progress and completion include this{' '}
                  {activeKind === 'milestone' ? 'milestone' : 'task'}.
                </Text>
              </View>
              <Switch
                accessibilityLabel="Required for parent"
                value={isRequired}
                onValueChange={setIsRequired}
                disabled={busy}
                trackColor={{ false: colors.border, true: colors.accent }}
                thumbColor={colors.text}
              />
            </View>
          ) : null}

          <View style={styles.switchRow}>
            <View style={styles.switchTextCol}>
              <Text style={styles.switchTitle}>Approval Gate</Text>
              <Text style={styles.switchHint}>
                Requires submit and approval before marking Completed.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Approval gate"
              value={requiresApproval}
              onValueChange={setRequiresApproval}
              disabled={busy}
              trackColor={{ false: colors.border, true: colors.primary }}
              thumbColor={colors.text}
            />
          </View>
        </View>

        {!isEdit && addKind === 'milestone' ? (
          <View style={styles.section}>
            <View style={styles.titleBadgeRow}>
              <Text style={styles.sectionTitle}>STARTER TASK</Text>
              <View style={styles.requiredBadge}>
                <Text style={styles.requiredBadgeText}>REQUIRED</Text>
              </View>
            </View>
            <Text style={styles.sectionHint}>
              Every Milestone requires at least one required Task child.
            </Text>

            <Text style={styles.fieldLabel}>Starter Task Title *</Text>
            <TextInput
              value={starterTaskTitle}
              onChangeText={setStarterTaskTitle}
              editable={!busy}
              placeholder="e.g., Draft initial checklist"
              placeholderTextColor={colors.textDim}
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Description</Text>
            <TextInput
              value={starterTaskDesc}
              onChangeText={setStarterTaskDesc}
              editable={!busy}
              multiline
              placeholder="Optional starter task notes..."
              placeholderTextColor={colors.textDim}
              style={[styles.input, styles.multilineInput]}
            />

            <Text style={styles.fieldLabel}>Priority</Text>
            <View style={styles.pillRow}>
              {PRIORITY_OPTIONS.map((opt) => {
                const active = starterTaskPriority === opt.value;
                return (
                  <Pressable
                    key={`st-prio-${opt.label}`}
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => setStarterTaskPriority(opt.value)}
                    style={[styles.optionPill, active && styles.optionPillActive]}
                  >
                    <Text
                      style={[
                        styles.optionPillText,
                        active && styles.optionPillTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>Deadline (Optional, YYYY-MM-DD)</Text>
            <TextInput
              value={starterTaskDeadline}
              onChangeText={setStarterTaskDeadline}
              editable={!busy}
              autoCapitalize="none"
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.textDim}
              style={styles.input}
            />

            <View style={styles.switchRow}>
              <View style={styles.switchTextCol}>
                <Text style={styles.switchTitle}>Starter Task Approval Gate</Text>
                <Text style={styles.switchHint}>
                  Requires submit & approval before completion.
                </Text>
              </View>
              <Switch
                accessibilityLabel="Starter task approval gate"
                value={starterTaskApproval}
                onValueChange={setStarterTaskApproval}
                disabled={busy}
                trackColor={{ false: colors.border, true: colors.primary }}
                thumbColor={colors.text}
              />
            </View>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel node changes"
          disabled={busy}
          onPress={onClose}
          style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
        >
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            isEdit
              ? 'Save node changes'
              : addKind === 'milestone'
                ? 'Add milestone branch'
                : 'Add task'
          }
          disabled={busy}
          onPress={() => void handleSubmit()}
          style={({ pressed }) => [
            styles.submitBtn,
            busy && styles.btnDisabled,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.submitBtnText}>
            {busy
              ? 'Saving…'
              : isEdit
                ? 'Save Changes'
                : addKind === 'milestone'
                  ? 'Add Milestone'
                  : 'Add Task'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Responsive Obsidian Dark modal for Add Task, Add Milestone Branch, and Edit Node flows. */
export function NodeFormModal({
  visible,
  goalId,
  graph,
  mode,
  initialParentId,
  editNode,
  sessionKey,
  onClose,
  onSaved,
}: NodeFormModalProps) {
  const { isMutating } = useGoalWorkspace();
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
      <KeyboardAvoidingView
        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : Platform.OS === 'android'
              ? 'height'
              : undefined
        }
        style={styles.backdrop}
      >
        {visible ? (
          <NodeFormBody
            key={sessionKey}
            goalId={goalId}
            graph={graph}
            initialMode={mode}
            initialParentId={initialParentId}
            editNode={editNode}
            onClose={onClose}
            onSaved={onSaved}
            onSubmittingChange={handleSubmittingChange}
          />
        ) : null}
      </KeyboardAvoidingView>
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
      maxWidth: 560,
      maxHeight: '92%',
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
    eyebrow: {
      color: colors.primaryText,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1.2,
    },
    dialogTitle: {
      color: colors.text,
      fontSize: 18,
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
      backgroundColor: colors.surface,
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
      gap: 16,
    },
    section: {
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: 14,
      gap: 8,
    },
    sectionTitle: {
      color: colors.accentText,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 1,
    },
    sectionHint: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    titleBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    requiredBadge: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 5,
      backgroundColor: colors.accentSoft,
      borderWidth: 1,
      borderColor: colors.accent,
    },
    requiredBadgeText: {
      color: colors.accentText,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.7,
    },
    segmentRow: {
      flexDirection: 'row',
      gap: 8,
    },
    segmentBtn: {
      flex: 1,
      paddingVertical: 9,
      paddingHorizontal: 10,
      borderRadius: 9,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
      alignItems: 'center',
    },
    segmentBtnActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    segmentText: {
      color: colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    segmentTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    parentList: {
      gap: 6,
    },
    parentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      paddingHorizontal: 11,
      paddingVertical: 8,
    },
    parentRowSelected: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    parentRowTitle: {
      flex: 1,
      color: colors.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    parentRowTitleSelected: {
      color: colors.text,
    },
    parentRowKind: {
      color: colors.textDim,
      fontSize: 11,
      fontWeight: '600',
    },
    fieldLabel: {
      color: colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
      marginTop: 4,
    },
    input: {
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 9,
      paddingHorizontal: 12,
      paddingVertical: 9,
      color: colors.text,
      fontSize: 14,
    },
    multilineInput: {
      minHeight: 62,
      textAlignVertical: 'top',
    },
    pillRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
    },
    optionPill: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
    },
    optionPillActive: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    optionPillText: {
      color: colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    optionPillTextActive: {
      color: colors.accentText,
    },
    orderBlock: {
      gap: 6,
      marginTop: 2,
    },
    orderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    orderStepBtn: {
      width: 36,
      height: 36,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.background,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orderStepText: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '700',
    },
    orderInput: {
      flex: 1,
      textAlign: 'center',
    },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      marginTop: 6,
    },
    switchTextCol: {
      flex: 1,
      gap: 2,
    },
    switchTitle: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '600',
    },
    switchHint: {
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
    submitBtn: {
      paddingHorizontal: 16,
      paddingVertical: 10,
      borderRadius: 9,
      backgroundColor: colors.primary,
    },
    submitBtnText: {
      color: colors.textOnPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    btnDisabled: {
      opacity: 0.55,
    },
    pressed: {
      opacity: 0.78,
    },
  });
