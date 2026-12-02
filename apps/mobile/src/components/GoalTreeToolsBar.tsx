import type { TracciColors } from '@tracci/design-tokens';
import type { GoalNode, GoalNodeStatus, NodeId } from '@tracci/shared-types';
import React, { useMemo } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export interface GoalTreeToolsBarProps {
  searchOpen: boolean;
  onToggleSearch: () => void;
  searchQuery: string;
  onChangeSearchQuery: (query: string) => void;
  statusFilter: GoalNodeStatus | 'all';
  onChangeStatusFilter: (status: GoalNodeStatus | 'all') => void;
  matches: readonly GoalNode[];
  onSelectMatch: (nodeId: NodeId) => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  focusedLabel: string | null;
  showMinimap: boolean;
  onToggleMinimap: () => void;
}

const STATUS_FILTERS: readonly { label: string; value: GoalNodeStatus | 'all' }[] = [
  { label: 'All', value: 'all' },
  { label: 'Available', value: 'available' },
  { label: 'In Progress', value: 'in_progress' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Rejected', value: 'rejected' },
  { label: 'Completed', value: 'completed' },
  { label: 'Locked', value: 'locked' },
];

/** Compact Search, Focus Mode, and Minimap controls for Goal Tree exploration. */
export function GoalTreeToolsBar({
  searchOpen,
  onToggleSearch,
  searchQuery,
  onChangeSearchQuery,
  statusFilter,
  onChangeStatusFilter,
  matches,
  onSelectMatch,
  focusMode,
  onToggleFocusMode,
  focusedLabel,
  showMinimap,
  onToggleMinimap,
}: GoalTreeToolsBarProps) {
  const { colors, statusTokens } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const hasActiveFilter = searchQuery.trim().length > 0 || statusFilter !== 'all';

  return (
    <View style={styles.wrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.toolRow}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: searchOpen || hasActiveFilter }}
          accessibilityLabel="Toggle search and filter"
          onPress={onToggleSearch}
          style={[
            styles.toolPill,
            (searchOpen || hasActiveFilter) && styles.toolPillAccent,
          ]}
        >
          <Text
            style={[
              styles.toolText,
              (searchOpen || hasActiveFilter) && styles.toolTextAccent,
            ]}
          >
            {hasActiveFilter ? `Filter (${matches.length})` : 'Search & Filter'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: focusMode }}
          accessibilityLabel="Toggle Focus Mode"
          onPress={onToggleFocusMode}
          style={[styles.toolPill, focusMode && styles.toolPillPrimary]}
        >
          <Text style={[styles.toolText, focusMode && styles.toolTextPrimary]}>
            {focusMode
              ? focusedLabel
                ? `Focus: ${focusedLabel}`
                : 'Focus Mode On'
              : 'Focus Mode'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: showMinimap }}
          accessibilityLabel="Toggle minimap"
          onPress={onToggleMinimap}
          style={[styles.toolPill, showMinimap && styles.toolPillAccent]}
        >
          <Text style={[styles.toolText, showMinimap && styles.toolTextAccent]}>
            Minimap
          </Text>
        </Pressable>
      </ScrollView>

      {searchOpen ? (
        <View style={styles.searchPanel}>
          <View style={styles.inputRow}>
            <TextInput
              value={searchQuery}
              onChangeText={onChangeSearchQuery}
              placeholder="Search nodes by title or note…"
              placeholderTextColor={colors.textDim}
              style={styles.searchInput}
              autoCapitalize="none"
            />
            {hasActiveFilter ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search and filters"
                onPress={() => {
                  onChangeSearchQuery('');
                  onChangeStatusFilter('all');
                }}
                style={styles.clearBtn}
              >
                <Text style={styles.clearBtnText}>Clear</Text>
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            {STATUS_FILTERS.map((opt) => {
              const active = statusFilter === opt.value;
              return (
                <Pressable
                  key={opt.value}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => onChangeStatusFilter(opt.value)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {hasActiveFilter ? (
            matches.length === 0 ? (
              <Text style={styles.noMatchText}>No nodes match your filter.</Text>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.matchesRow}
              >
                {matches.slice(0, 15).map((node) => {
                  const tok = statusTokens[node.status];
                  return (
                    <Pressable
                      key={node.id}
                      accessibilityRole="button"
                      accessibilityLabel={`Jump to ${node.title}`}
                      onPress={() => onSelectMatch(node.id)}
                      style={styles.matchPill}
                    >
                      <View style={[styles.matchDot, { backgroundColor: tok.accent }]} />
                      <Text numberOfLines={1} style={styles.matchText}>
                        {node.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    wrap: {
      backgroundColor: colors.surfaceMuted,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingVertical: 6,
      gap: 8,
    },
    toolRow: {
      paddingHorizontal: 14,
      alignItems: 'center',
      gap: 8,
    },
    toolPill: {
      maxWidth: 210,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    toolPillAccent: {
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
    },
    toolPillPrimary: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    toolText: {
      color: colors.textSecondary,
      fontSize: 11.5,
      fontWeight: '600',
    },
    toolTextAccent: {
      color: colors.accentText,
      fontWeight: '700',
    },
    toolTextPrimary: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    searchPanel: {
      paddingHorizontal: 14,
      gap: 8,
    },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    searchInput: {
      flex: 1,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 8,
      paddingHorizontal: 11,
      paddingVertical: 7,
      color: colors.text,
      fontSize: 13,
    },
    clearBtn: {
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    clearBtnText: {
      color: colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    chipsRow: {
      gap: 6,
    },
    chip: {
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 6,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    chipActive: {
      borderColor: colors.primary,
      backgroundColor: colors.primarySoft,
    },
    chipText: {
      color: colors.textSecondary,
      fontSize: 11,
      fontWeight: '600',
    },
    chipTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    noMatchText: {
      color: colors.textDim,
      fontSize: 12,
    },
    matchesRow: {
      gap: 6,
    },
    matchPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      maxWidth: 185,
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: 7,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    matchDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    matchText: {
      color: colors.text,
      fontSize: 11.5,
      fontWeight: '600',
    },
  });
