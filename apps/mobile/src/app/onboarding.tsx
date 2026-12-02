import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/ThemeContext.tsx';

const GUIDE_CARDS = [
  {
    step: '1 of 3',
    title: 'Structure your goals',
    body: 'Every goal branches into milestones and tasks. You can run several main goals side by side without them blocking each other.',
    highlight: 'Main Goal → Milestones → Tasks',
  },
  {
    step: '2 of 3',
    title: 'Required vs. optional steps',
    body: 'Progress is calculated from required steps only. Optional tasks let you track bonus work without holding up a milestone.',
    highlight: 'Accurate bottom-up progress',
  },
  {
    step: '3 of 3',
    title: 'Dependencies & reviews',
    body: 'Set prerequisites to control work order, submit finished steps for review when needed, and preview what is affected before deleting.',
    highlight: 'Built-in dependency checks',
  },
] as const;

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [index, setIndex] = useState(0);

  const card = GUIDE_CARDS[index];
  const isLast = index === GUIDE_CARDS.length - 1;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(insets.top, 20) + 12, paddingBottom: Math.max(insets.bottom, 24) },
      ]}
    >
      <View style={styles.container}>
        <View style={styles.topRow}>
          <Text style={styles.brand}>QUICK GUIDE</Text>
          <Pressable accessibilityRole="button" onPress={() => router.replace('/(tabs)/goals')}>
            <Text style={styles.skipText}>Skip</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.stepLabel}>{card.step}</Text>
          <Text style={styles.cardTitle}>{card.title}</Text>
          <Text style={styles.cardBody}>{card.body}</Text>
          <View style={styles.highlightBadge}>
            <Text style={styles.highlightText}>{card.highlight}</Text>
          </View>
        </View>

        <View style={styles.dots}>
          {GUIDE_CARDS.map((item, idx) => (
            <Pressable
              key={item.step}
              onPress={() => setIndex(idx)}
              style={[styles.dot, idx === index && styles.dotActive]}
            />
          ))}
        </View>

        <View style={styles.actionsRow}>
          {index > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setIndex((prev) => Math.max(0, prev - 1))}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Back</Text>
            </Pressable>
          ) : null}

          {!isLast ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setIndex((prev) => Math.min(GUIDE_CARDS.length - 1, prev + 1))}
              style={[styles.primaryButton, styles.flexButton]}
            >
              <Text style={styles.primaryButtonText}>Next</Text>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace('/(tabs)/goals')}
              style={[styles.primaryButton, styles.flexButton]}
            >
              <Text style={styles.primaryButtonText}>Go to Goals</Text>
            </Pressable>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20 },
    container: { width: '100%', maxWidth: 460, alignSelf: 'center', gap: 20 },
    topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    brand: { color: colors.primaryText, fontSize: 12, fontWeight: '700', letterSpacing: 1 },
    skipText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 16,
      padding: 22,
      gap: 12,
    },
    stepLabel: { color: colors.accentText, fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
    cardTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
    cardBody: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
    highlightBadge: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      marginTop: 4,
    },
    highlightText: { color: colors.primaryText, fontSize: 13, fontWeight: '700' },
    dots: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.borderStrong },
    dotActive: { width: 22, backgroundColor: colors.primary },
    actionsRow: { flexDirection: 'row', gap: 10 },
    flexButton: { flex: 1 },
    primaryButton: {
      backgroundColor: colors.primary,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
    },
    primaryButtonText: { color: colors.textOnPrimary, fontSize: 15, fontWeight: '700' },
    secondaryButton: {
      paddingHorizontal: 18,
      paddingVertical: 14,
      borderRadius: 12,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
    },
    secondaryButtonText: { color: colors.textSecondary, fontSize: 15, fontWeight: '600' },
  });
