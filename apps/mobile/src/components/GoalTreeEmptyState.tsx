import { colors } from '@tracci/design-tokens';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export interface GoalTreeEmptyStateProps {
  onLoadSample: () => void;
}

/** TRACCI-branded empty state displayed when no goal tree is active. */
export function GoalTreeEmptyState({ onLoadSample }: GoalTreeEmptyStateProps) {
  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>TRACCI</Text>
        </View>
        <Text style={styles.title}>No Goal Tree Loaded</Text>
        <Text style={styles.body}>
          TRACCI organizes execution as a horizontal progression tree across
          parallel branches, approval gates, and prerequisite unlocks.
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Load sample goal tree"
          onPress={onLoadSample}
          style={({ pressed }) => [
            styles.cta,
            pressed && styles.ctaPressed,
          ]}
        >
          <Text style={styles.ctaText}>Load Sample Goal Tree</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
    alignItems: 'flex-start',
    gap: 12,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(139, 92, 246, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(139, 92, 246, 0.45)',
  },
  badgeText: {
    color: '#C4B5FD',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  title: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '700',
  },
  body: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  cta: {
    marginTop: 6,
    width: '100%',
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  ctaPressed: {
    opacity: 0.85,
  },
  ctaText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
});
