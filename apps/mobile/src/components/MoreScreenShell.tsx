import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export interface MoreScreenShellProps {
  eyebrow: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

/** Shared themed shell for More sub-screens with back navigation and safe-area padding. */
export function MoreScreenShell({
  eyebrow,
  title,
  subtitle,
  children,
}: MoreScreenShellProps) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/more');
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: Math.max(insets.top, 16) + 8,
          paddingBottom: Math.max(insets.bottom, 24) + 12,
        },
      ]}
    >
      <View style={styles.container}>
        <Pressable accessibilityRole="button" onPress={handleBack} style={styles.backBtn}>
          <Text style={styles.backText}>← Back</Text>
        </Pressable>
        <Text style={styles.eyebrow}>{eyebrow}</Text>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        {children}
      </View>
    </ScrollView>
  );
}

export interface DeferredModuleCardProps {
  moduleName: string;
  summary: string;
  v1AlternativeLabel: string;
  v1AlternativeRoute: string;
}

/** Honest, plain-English disclosure card for features scheduled after V1 beta. */
export function DeferredModuleView({
  moduleName,
  summary,
  v1AlternativeLabel,
  v1AlternativeRoute,
}: DeferredModuleCardProps) {
  const router = useRouter();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.deferredCard}>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>COMING LATER</Text>
      </View>
      <Text style={styles.deferredTitle}>{moduleName}</Text>
      <Text style={styles.deferredBody}>{summary}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.replace(v1AlternativeRoute as never)}
        style={styles.altBtn}
      >
        <Text style={styles.altBtnText}>{v1AlternativeLabel}</Text>
      </Pressable>
    </View>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 16 },
    container: { width: '100%', maxWidth: 860, alignSelf: 'center', gap: 12 },
    backBtn: { alignSelf: 'flex-start', paddingVertical: 4 },
    backText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
    eyebrow: { color: colors.primaryText, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
    title: { color: colors.text, fontSize: 26, fontWeight: '800' },
    subtitle: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 4 },
    deferredCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 18,
      gap: 10,
    },
    badge: {
      alignSelf: 'flex-start',
      backgroundColor: colors.warningSurface,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      borderRadius: 6,
      paddingHorizontal: 8,
      paddingVertical: 4,
    },
    badgeText: { color: colors.warningText, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
    deferredTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
    deferredBody: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
    altBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
      marginTop: 4,
    },
    altBtnText: { color: colors.textOnPrimary, fontSize: 13, fontWeight: '700' },
  });
