import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

interface HubItem {
  title: string;
  subtitle: string;
  route: string;
  badge?: string;
}

const CORE_HUB_ITEMS: readonly HubItem[] = [
  {
    title: 'Analytics',
    subtitle: 'Completion totals, statuses, and priorities',
    route: '/more/analytics',
  },
  {
    title: 'Reviews & History',
    subtitle: 'Approval queue, rejections, and workspace activity',
    route: '/more/reviews',
  },
  {
    title: 'Settings',
    subtitle: 'Appearance, local storage, quick guide, and data',
    route: '/more/settings',
  },
  {
    title: 'Help & Feedback',
    subtitle: 'Quick guide, bug reports, and beta version info',
    route: '/more/help',
  },
  {
    title: 'Privacy & Terms',
    subtitle: 'How your data is handled and deleted',
    route: '/more/legal',
  },
];

const UPCOMING_ITEMS: readonly HubItem[] = [
  {
    title: 'Notifications',
    subtitle: 'Deadline alerts and mobile push reminders',
    route: '/more/notifications',
    badge: 'Later',
  },
  {
    title: 'Discipline Mode',
    subtitle: 'Stricter locks for critical commitments',
    route: '/more/discipline',
    badge: 'Later',
  },
  {
    title: 'Accountability',
    subtitle: 'Shared goal reviews with trusted partners',
    route: '/more/accountability',
    badge: 'Later',
  },
  {
    title: 'Achievements',
    subtitle: 'Progress milestones and verified streaks',
    route: '/more/achievements',
    badge: 'Later',
  },
];

/** Clean More hub organizing active utilities, preferences, and upcoming tools. */
export default function MoreTabScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const renderGroup = (heading: string, items: readonly HubItem[]) => (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{heading}</Text>
      <View style={styles.card}>
        {items.map((item, idx) => (
          <Pressable
            key={item.route}
            accessibilityRole="button"
            onPress={() => router.push(item.route as never)}
            style={({ pressed }) => [
              styles.row,
              idx > 0 && styles.rowBorder,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.rowMain}>
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.rowSub}>{item.subtitle}</Text>
            </View>
            {item.badge ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{item.badge}</Text>
              </View>
            ) : (
              <Text style={styles.chevron}>›</Text>
            )}
          </Pressable>
        ))}
      </View>
    </View>
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(insets.top, 16) + 8, paddingBottom: 28 },
      ]}
    >
      <View style={styles.container}>
        <Text style={styles.eyebrow}>WORKSPACE</Text>
        <Text style={styles.title}>More</Text>
        {renderGroup('GENERAL', CORE_HUB_ITEMS)}
        {renderGroup('UPCOMING FEATURES', UPCOMING_ITEMS)}
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 16 },
    container: { width: '100%', maxWidth: 860, alignSelf: 'center', gap: 16 },
    eyebrow: { color: colors.primaryText, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
    title: { color: colors.text, fontSize: 26, fontWeight: '800' },
    group: { gap: 8 },
    groupTitle: { color: colors.textDim, fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      overflow: 'hidden',
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    rowBorder: {
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    rowMain: { flex: 1, minWidth: 0 },
    rowTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
    rowSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
    badge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 6,
      borderWidth: 1,
      backgroundColor: colors.surfaceMuted,
      borderColor: colors.border,
    },
    badgeText: { fontSize: 11, fontWeight: '600', color: colors.textDim },
    chevron: { color: colors.textDim, fontSize: 20, fontWeight: '600' },
    pressed: { backgroundColor: colors.surfaceMuted },
  });
