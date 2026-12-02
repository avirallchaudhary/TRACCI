import type { TracciColors } from '@tracci/design-tokens';
import type { GoalId, GoalPriority } from '@tracci/shared-types';
import React, { useMemo, useState } from 'react';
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
  buildCreateMainGoalInput,
  formatEngineFailureMessage,
} from '../state/nodeBuilders.ts';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export interface CreateGoalModalProps {
  visible: boolean;
  onClose: () => void;
  onCreated: (goalId: GoalId) => void;
}

const PRIORITY_OPTIONS: readonly { label: string; value: GoalPriority | null }[] = [
  { label: 'None', value: null },
  { label: 'Low', value: 'low' },
  { label: 'Medium', value: 'medium' },
  { label: 'High', value: 'high' },
  { label: 'Critical', value: 'critical' },
];

/** Responsive modal for manually creating an independent Main Goal tree. */
export function CreateGoalModal({
  visible,
  onClose,
  onCreated,
}: CreateGoalModalProps) {
  const { createMainGoal, isMutating } = useGoalWorkspace();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<GoalPriority | null>(null);
  const [deadline, setDeadline] = useState('');
  const [requiresApproval, setRequiresApproval] = useState(false);

  const [useStarterMilestone, setUseStarterMilestone] = useState(false);
  const [msTitle, setMsTitle] = useState('');
  const [msDescription, setMsDescription] = useState('');
  const [msPriority, setMsPriority] = useState<GoalPriority | null>(null);
  const [msDeadline, setMsDeadline] = useState('');
  const [msRequiresApproval, setMsRequiresApproval] = useState(false);

  const [taskTitle, setTaskTitle] = useState('');
  const [taskDescription, setTaskDescription] = useState('');
  const [taskPriority, setTaskPriority] = useState<GoalPriority | null>(null);
  const [taskDeadline, setTaskDeadline] = useState('');
  const [taskRequiresApproval, setTaskRequiresApproval] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setPriority(null);
    setDeadline('');
    setRequiresApproval(false);
    setUseStarterMilestone(false);
    setMsTitle('');
    setMsDescription('');
    setMsPriority(null);
    setMsDeadline('');
    setMsRequiresApproval(false);
    setTaskTitle('');
    setTaskDescription('');
    setTaskPriority(null);
    setTaskDeadline('');
    setTaskRequiresApproval(false);
    setErrorMessage(null);
  };

  const handleClose = () => {
    if (submitting || isMutating) {
      return;
    }
    resetForm();
    onClose();
  };

  const handleSubmit = async () => {
    if (submitting || isMutating) {
      return;
    }

    setErrorMessage(null);
    setSubmitting(true);

    try {
      const payload = buildCreateMainGoalInput({
        title,
        description,
        priority,
        deadline,
        requiresApproval,
        useStarterMilestone,
        starterMilestone: useStarterMilestone
          ? {
              title: msTitle,
              description: msDescription,
              priority: msPriority,
              deadline: msDeadline,
              requiresApproval: msRequiresApproval,
            }
          : undefined,
        starterTask: {
          title: taskTitle,
          description: taskDescription,
          priority: taskPriority,
          deadline: taskDeadline,
          requiresApproval: taskRequiresApproval,
        },
      });

      const res = await createMainGoal(payload);
      if (!res.ok) {
        setErrorMessage(formatEngineFailureMessage(res));
        return;
      }

      resetForm();
      onCreated(res.goalId);
    } finally {
      setSubmitting(false);
    }
  };

  const busy = submitting || isMutating;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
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
        <View style={styles.dialog}>
          <View style={styles.dialogHeader}>
            <View>
              <Text style={styles.eyebrow}>NEW GOAL TREE</Text>
              <Text style={styles.dialogTitle}>Create Main Goal</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close create goal modal"
              disabled={busy}
              onPress={handleClose}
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

            {/* Main Goal Details */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>MAIN GOAL</Text>

              <Text style={styles.fieldLabel}>Title *</Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                editable={!busy}
                placeholder="e.g., Ship TRACCI Android Beta"
                placeholderTextColor={colors.textDim}
                style={styles.input}
              />

              <Text style={styles.fieldLabel}>Description</Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                editable={!busy}
                multiline
                placeholder="Optional outcome notes or target scope..."
                placeholderTextColor={colors.textDim}
                style={[styles.input, styles.multilineInput]}
              />

              <Text style={styles.fieldLabel}>Priority</Text>
              <View style={styles.pillRow}>
                {PRIORITY_OPTIONS.map((opt) => {
                  const active = priority === opt.value;
                  return (
                    <Pressable
                      key={opt.label}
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
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textDim}
                style={styles.input}
              />

              <View style={styles.switchRow}>
                <View style={styles.switchTextCol}>
                  <Text style={styles.switchTitle}>Require Final Approval</Text>
                  <Text style={styles.switchHint}>
                    Requires manual review before Main Goal marks Completed.
                  </Text>
                </View>
                <Switch
                  value={requiresApproval}
                  onValueChange={setRequiresApproval}
                  disabled={busy}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.text}
                />
              </View>
            </View>

            {/* Starter Structure Mode */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>STARTER STRUCTURE</Text>
              <Text style={styles.sectionHint}>
                Every Main Goal starts with at least one required Task so progress computes cleanly from 0%.
              </Text>

              <View style={styles.segmentRow}>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => setUseStarterMilestone(false)}
                  style={[
                    styles.segmentBtn,
                    !useStarterMilestone && styles.segmentBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      !useStarterMilestone && styles.segmentTextActive,
                    ]}
                  >
                    Direct Required Task
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => setUseStarterMilestone(true)}
                  style={[
                    styles.segmentBtn,
                    useStarterMilestone && styles.segmentBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      useStarterMilestone && styles.segmentTextActive,
                    ]}
                  >
                    Milestone + Task
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Optional Starter Milestone */}
            {useStarterMilestone ? (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>STARTER MILESTONE</Text>

                <Text style={styles.fieldLabel}>Milestone Title *</Text>
                <TextInput
                  value={msTitle}
                  onChangeText={setMsTitle}
                  editable={!busy}
                  placeholder="e.g., Phase 1: Architecture"
                  placeholderTextColor={colors.textDim}
                  style={styles.input}
                />

                <Text style={styles.fieldLabel}>Description</Text>
                <TextInput
                  value={msDescription}
                  onChangeText={setMsDescription}
                  editable={!busy}
                  multiline
                  placeholder="Optional milestone notes..."
                  placeholderTextColor={colors.textDim}
                  style={[styles.input, styles.multilineInput]}
                />

                <Text style={styles.fieldLabel}>Priority</Text>
                <View style={styles.pillRow}>
                  {PRIORITY_OPTIONS.map((opt) => {
                    const active = msPriority === opt.value;
                    return (
                      <Pressable
                        key={`ms-${opt.label}`}
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={() => setMsPriority(opt.value)}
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
                  value={msDeadline}
                  onChangeText={setMsDeadline}
                  editable={!busy}
                  autoCapitalize="none"
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textDim}
                  style={styles.input}
                />

                <View style={styles.switchRow}>
                  <View style={styles.switchTextCol}>
                    <Text style={styles.switchTitle}>Milestone Approval Gate</Text>
                    <Text style={styles.switchHint}>
                      Requires approval after milestone children finish.
                    </Text>
                  </View>
                  <Switch
                    value={msRequiresApproval}
                    onValueChange={setMsRequiresApproval}
                    disabled={busy}
                    trackColor={{ false: colors.border, true: colors.primary }}
                    thumbColor={colors.text}
                  />
                </View>
              </View>
            ) : null}

            {/* Mandatory Required Starter Task */}
            <View style={styles.section}>
              <View style={styles.titleBadgeRow}>
                <Text style={styles.sectionTitle}>STARTER TASK</Text>
                <View style={styles.requiredBadge}>
                  <Text style={styles.requiredBadgeText}>REQUIRED</Text>
                </View>
              </View>

              <Text style={styles.fieldLabel}>Task Title *</Text>
              <TextInput
                value={taskTitle}
                onChangeText={setTaskTitle}
                editable={!busy}
                placeholder="e.g., Define initial project spec"
                placeholderTextColor={colors.textDim}
                style={styles.input}
              />

              <Text style={styles.fieldLabel}>Description</Text>
              <TextInput
                value={taskDescription}
                onChangeText={setTaskDescription}
                editable={!busy}
                multiline
                placeholder="Optional execution details..."
                placeholderTextColor={colors.textDim}
                style={[styles.input, styles.multilineInput]}
              />

              <Text style={styles.fieldLabel}>Priority</Text>
              <View style={styles.pillRow}>
                {PRIORITY_OPTIONS.map((opt) => {
                  const active = taskPriority === opt.value;
                  return (
                    <Pressable
                      key={`task-${opt.label}`}
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => setTaskPriority(opt.value)}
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
                value={taskDeadline}
                onChangeText={setTaskDeadline}
                editable={!busy}
                autoCapitalize="none"
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textDim}
                style={styles.input}
              />

              <View style={styles.switchRow}>
                <View style={styles.switchTextCol}>
                  <Text style={styles.switchTitle}>Task Approval Gate</Text>
                  <Text style={styles.switchHint}>
                    Requires submit & approval before completion.
                  </Text>
                </View>
                <Switch
                  value={taskRequiresApproval}
                  onValueChange={setTaskRequiresApproval}
                  disabled={busy}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={colors.text}
                />
              </View>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel create main goal"
              disabled={busy}
              onPress={handleClose}
              style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Submit new main goal"
              disabled={busy}
              onPress={() => void handleSubmit()}
              style={({ pressed }) => [
                styles.submitBtn,
                busy && styles.btnDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.submitBtnText}>
                {busy ? 'Creating…' : 'Create Goal Tree'}
              </Text>
            </Pressable>
          </View>
        </View>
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
      paddingHorizontal: 18,
      paddingVertical: 14,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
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
    scroll: {
      flexShrink: 1,
    },
    scrollContent: {
      padding: 18,
      gap: 16,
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
    segmentRow: {
      flexDirection: 'row',
      gap: 8,
      marginTop: 4,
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
