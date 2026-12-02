import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/AuthContext.tsx';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { enterLocalOfflineMode } = useAuth();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const handleOfflineContinue = () => {
    enterLocalOfflineMode();
    router.replace('/(tabs)');
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: Math.max(insets.top, 24) + 16,
          paddingBottom: Math.max(insets.bottom, 24) + 16,
        },
      ]}
    >
      <View style={styles.container}>
        <View style={styles.brandBlock}>
          <Text style={styles.eyebrow}>V1 PUBLIC BETA · GUEST MODE</Text>
          <Text style={styles.title}>TRACCI</Text>
          <Text style={styles.tagline}>FOCUS. EXECUTE. UNLOCK.</Text>
          <Text style={styles.subtitle}>
            Break complex goals into clear steps, map prerequisites, and track real progress from
            start to finish.
          </Text>
        </View>

        <View style={styles.featureCard}>
          <Text style={styles.featureRowTitle}>How TRACCI works</Text>
          <Text style={styles.featureRowBody}>
            • Visual goal trees with milestones and concrete tasks
          </Text>
          <Text style={styles.featureRowBody}>
            • Prerequisites that unlock work in the right order
          </Text>
          <Text style={styles.featureRowBody}>
            • Bottom-up progress calculated directly from required steps
          </Text>
        </View>

        <View style={styles.noticeBox}>
          <Text style={styles.noticeTitle}>Stored locally on this device</Text>
          <Text style={styles.noticeText}>
            TRACCI V1 runs in Guest Mode with no sign-up required. Your goals, tasks, and theme
            preferences stay only on this device. Clearing app data or uninstalling TRACCI will
            permanently remove your local data. Cloud accounts and sync are scheduled for the next
            release.
          </Text>
        </View>

        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            onPress={handleOfflineContinue}
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
          >
            <Text style={styles.primaryButtonText}>Continue as Guest</Text>
          </Pressable>
        </View>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/more/legal')}
          style={({ pressed }) => [styles.legalLinkWrap, pressed && styles.pressed]}
        >
          <Text style={styles.legalLink}>Privacy Policy &amp; Terms</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    content: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: 20,
    },
    container: {
      width: '100%',
      maxWidth: 440,
      alignSelf: 'center',
      gap: 20,
    },
    brandBlock: {
      gap: 6,
    },
    eyebrow: {
      color: colors.primaryText,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 1.2,
    },
    title: {
      color: colors.text,
      fontSize: 36,
      fontWeight: '800',
      letterSpacing: 0.6,
    },
    tagline: {
      color: colors.accentText,
      fontSize: 13,
      fontWeight: '700',
      letterSpacing: 1.8,
    },
    subtitle: {
      color: colors.textSecondary,
      fontSize: 15,
      lineHeight: 22,
      marginTop: 6,
    },
    featureCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 16,
      gap: 8,
    },
    featureRowTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '700',
      marginBottom: 2,
    },
    featureRowBody: {
      color: colors.textSecondary,
      fontSize: 13,
      lineHeight: 19,
    },
    noticeBox: {
      backgroundColor: colors.warningSurface,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      borderRadius: 12,
      padding: 14,
      gap: 4,
    },
    noticeTitle: {
      color: colors.warningText,
      fontSize: 13,
      fontWeight: '700',
    },
    noticeText: {
      color: colors.textSecondary,
      fontSize: 12,
      lineHeight: 18,
    },
    actions: {
      gap: 10,
    },
    primaryButton: {
      backgroundColor: colors.primary,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
    },
    primaryButtonText: {
      color: colors.textOnPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    secondaryButton: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
    },
    secondaryButtonText: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '600',
    },
    ghostButton: {
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
      borderRadius: 12,
      paddingVertical: 13,
      alignItems: 'center',
    },
    ghostButtonText: {
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: '600',
    },
    legalLinkWrap: {
      alignItems: 'center',
      paddingVertical: 6,
    },
    legalLink: {
      color: colors.textDim,
      fontSize: 12,
      textDecorationLine: 'underline',
    },
    pressed: {
      opacity: 0.82,
    },
  });
