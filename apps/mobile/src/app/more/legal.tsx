import type { TracciColors } from '@tracci/design-tokens';
import React, { useMemo } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { MoreScreenShell } from '../../components/MoreScreenShell.tsx';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

const SUPPORT_EMAIL = 'avirallchaudhary.a@gmail.com';

/** In-app Privacy Policy & Terms summary for Guest-first TRACCI V1. */
export default function LegalScreen() {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const handleOpenSupportEmail = () => {
    void Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {
      // Ignore launcher failures on devices without a mail client configured.
    });
  };

  return (
    <MoreScreenShell
      eyebrow="LEGAL"
      title="Privacy & Terms"
      subtitle="TRACCI V1 · Guest-First Local Release"
    >
      <View style={styles.card}>
        <Text style={styles.cardTitle}>1. Developer &amp; Support</Text>
        <Text style={styles.bodyText}>Product: TRACCI (Version 1.0.0 · Guest Mode)</Text>
        <Text style={styles.bodyText}>Developer: Avik</Text>
        <Text style={styles.bodyText}>Governing Jurisdiction: India</Text>
        <Pressable
          accessibilityRole="link"
          onPress={handleOpenSupportEmail}
          style={({ pressed }) => [styles.linkRow, pressed && styles.linkPressed]}
        >
          <Text style={styles.bodyText}>Support &amp; Privacy: </Text>
          <Text selectable style={styles.linkText}>
            {SUPPORT_EMAIL}
          </Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>2. Local Device Storage (V1)</Text>
        <Text style={styles.bodyText}>
          TRACCI V1 launches in Guest Mode. Your Main Goals, Milestones, Tasks, dependencies, review
          notes, rejection history, and theme preferences are stored strictly on this device only.
        </Text>
        <Text style={styles.bodyText}>
          TRACCI V1 contains no ad trackers, third-party analytics SDKs, or embedded AI API keys.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>3. No Cloud Accounts, Sync, or Backup in V1</Text>
        <Text style={styles.bodyText}>
          Cloud account registration, cross-device cloud synchronization, and remote cloud backup
          are not available in TRACCI V1. Your workspace stays strictly on this device.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>4. Deleting Your Data</Text>
        <Text style={styles.bodyText}>
          You can delete individual goals inside the Goals tab at any time. Clearing TRACCI app
          storage in system settings or uninstalling the app can permanently delete all locally
          stored Guest workspace data, and removed local data cannot be recovered remotely.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>5. Privacy &amp; Terms Summary</Text>
        <Text style={styles.bodyText}>
          TRACCI V1 is provided as-is without guarantees of uninterrupted availability. Avoid saving
          sensitive financial, medical, or confidential credentials inside goal notes. Features
          marked as upcoming roadmap items remain inactive in V1.
        </Text>
      </View>
    </MoreScreenShell>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 16,
      gap: 6,
    },
    cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
    bodyText: { color: colors.textSecondary, fontSize: 13, lineHeight: 20 },
    linkRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      paddingTop: 2,
    },
    linkPressed: { opacity: 0.75 },
    linkText: {
      color: colors.primaryText,
      fontSize: 13,
      lineHeight: 20,
      fontWeight: '600',
      textDecorationLine: 'underline',
    },
  });
