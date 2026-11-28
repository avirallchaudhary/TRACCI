import { canvasTokens, colors, statusTokens } from '@tracci/design-tokens';
import type { GoalNodeStatus } from '@tracci/shared-types';
import React from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

const STATUS_LEGEND_ORDER: readonly GoalNodeStatus[] = [
  'locked',
  'available',
  'in_progress',
  'submitted',
  'approved',
  'rejected',
  'completed',
];

/**
 * Compact command-center legend explaining the 7 node states,
 * hierarchy vs. prerequisite connectors, and core canvas gestures.
 */
export function GoalTreeLegend() {
  const hintText =
    Platform.OS === 'web'
      ? 'Scroll to zoom · Drag to pan · Click node to inspect · Fit resets view'
      : 'Pinch to zoom · Drag to pan · Tap node to inspect · Fit resets view';

  return (
    <View style={styles.bar}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        <View style={styles.section}>
          {STATUS_LEGEND_ORDER.map((status) => {
            const token = statusTokens[status];
            return (
              <View key={status} style={styles.item}>
                <View style={[styles.dot, { backgroundColor: token.accent }]} />
                <Text style={styles.label}>{token.label}</Text>
              </View>
            );
          })}
        </View>

        <View style={styles.divider} />

        <View style={styles.section}>
          <View style={styles.item}>
            <View style={[styles.solidLine, { backgroundColor: colors.accent }]} />
            <Text style={styles.label}>Hierarchy</Text>
          </View>
          <View style={styles.item}>
            <View style={styles.dashedRow}>
              <View
                style={[styles.dashSegment, { backgroundColor: canvasTokens.prerequisiteMet }]}
              />
              <View
                style={[styles.dashSegment, { backgroundColor: canvasTokens.prerequisiteMet }]}
              />
            </View>
            <Text style={styles.label}>Prerequisite</Text>
          </View>
        </View>

        <View style={styles.divider} />

        <Text style={styles.hint}>{hintText}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surfaceMuted,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: 6,
  },
  scrollContent: {
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 12,
  },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  solidLine: {
    width: 14,
    height: 2,
    borderRadius: 1,
  },
  dashedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  dashSegment: {
    width: 5,
    height: 2,
    borderRadius: 1,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  divider: {
    width: 1,
    height: 14,
    backgroundColor: colors.border,
  },
  hint: {
    color: colors.textDim,
    fontSize: 11,
  },
});
