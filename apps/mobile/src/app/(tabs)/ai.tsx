import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

const PLANNED_FEATURES = [
  {
    title: 'Goal breakdown suggestions',
    description: 'Draft initial milestones and tasks from a high-level goal description.',
  },
  {
    title: 'Blocker check',
    description: 'Surface prerequisite bottlenecks and tight deadlines across active trees.',
  },
  {
    title: 'Weekly review summary',
    description: 'Summarize finished required tasks and what is scheduled next.',
  },
] as const;

/** Calm, honest preview for upcoming AI tools without simulated output. */
export default function AiTabScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(insets.top, 16) + 8, paddingBottom: 28 },
      ]}
    >
      <View style={styles.container}>
        <View style={styles.badgeRow}>
          <Text style={styles.badgeText}>COMING AFTER BETA</Text>
        </View>

        <Text style={styles.title}>TRACCI AI</Text>
        <Text style={styles.subtitle}>
          AI-assisted planning is scheduled after the V1 beta. Everything you need to build and
          track goals works manually right now.
        </Text>

        <View style={styles.calloutCard}>
          <Text style={styles.calloutTitle}>Ready to use today</Text>
          <Text style={styles.calloutBody}>
            Create main goals, add milestones and tasks, manage prerequisites, and track progress
            directly from the Goals tab.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/(tabs)/goals')}
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnText}>Go to Goals</Text>
          </Pressable>
        </View>

        <Text style={styles.sectionHeading}>Planned tools</Text>
        {PLANNED_FEATURES.map((item) => (
          <View key={item.title} style={styles.featureCard}>
            <Text style={styles.featureTitle}>{item.title}</Text>
            <Text style={styles.featureBody}>{item.description}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 16 },
    container: { width: '100%', maxWidth: 820, alignSelf: 'center', gap: 14 },
    badgeRow: {
      alignSelf: 'flex-start',
      backgroundColor: colors.warningSurface,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      borderRadius: 8,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    badgeText: { color: colors.warningText, fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
    title: { color: colors.text, fontSize: 26, fontWeight: '800' },
    subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
    calloutCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 14,
      padding: 18,
      gap: 10,
    },
    calloutTitle: { color: colors.accentText, fontSize: 16, fontWeight: '700' },
    calloutBody: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    primaryBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingHorizontal: 16,
      paddingVertical: 11,
      marginTop: 2,
    },
    primaryBtnText: { color: colors.textOnPrimary, fontSize: 14, fontWeight: '700' },
    sectionHeading: { color: colors.textDim, fontSize: 12, fontWeight: '700', letterSpacing: 0.6 },
    featureCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 15,
      gap: 4,
    },
    featureTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
    featureBody: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  });
