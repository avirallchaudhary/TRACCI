import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../auth/AuthContext.tsx';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { recoveryAccessToken, completePasswordReset, clearRecoveryToken } = useAuth();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  const handleSubmit = async () => {
    setErrorMessage(null);
    if (newPassword !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await completePasswordReset(newPassword);
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setCompleted(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.screen}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        styles.content,
        { paddingTop: Math.max(insets.top, 20) + 12, paddingBottom: Math.max(insets.bottom, 24) },
      ]}
    >
      <View style={styles.container}>
        <Text style={styles.title}>Set new password</Text>

        {!recoveryAccessToken && !completed ? (
          <View style={styles.warningBox}>
            <Text style={styles.warningText}>
              Open the reset link from your email on this device, or request a new link.
            </Text>
          </View>
        ) : null}

        {errorMessage ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {completed ? (
          <View style={styles.successBox}>
            <Text style={styles.successText}>
              Your password is updated. Sign in with your new password to continue.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.replace('/(auth)/login')}
              style={styles.primaryButton}
            >
              <Text style={styles.primaryButtonText}>Go to Sign In</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>New password (min 8 characters)</Text>
              <TextInput
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
                autoCapitalize="none"
                style={styles.input}
                editable={!busy}
              />
            </View>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Confirm new password</Text>
              <TextInput
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
                autoCapitalize="none"
                style={styles.input}
                editable={!busy}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={busy || !recoveryAccessToken}
              onPress={handleSubmit}
              style={[styles.primaryButton, (busy || !recoveryAccessToken) && styles.disabled]}
            >
              {busy ? (
                <ActivityIndicator color={colors.textOnPrimary} />
              ) : (
                <Text style={styles.primaryButtonText}>Save Password</Text>
              )}
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                clearRecoveryToken();
                router.replace('/(auth)/login');
              }}
              style={styles.secondaryLink}
            >
              <Text style={styles.linkText}>Back to Sign In</Text>
            </Pressable>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20 },
    container: { width: '100%', maxWidth: 420, alignSelf: 'center', gap: 14 },
    title: { color: colors.text, fontSize: 26, fontWeight: '800' },
    fieldGroup: { gap: 6 },
    label: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
    input: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 12,
      color: colors.text,
      fontSize: 15,
    },
    primaryButton: {
      backgroundColor: colors.primary,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
    },
    primaryButtonText: { color: colors.textOnPrimary, fontSize: 15, fontWeight: '700' },
    disabled: { opacity: 0.5 },
    secondaryLink: { alignItems: 'center', paddingVertical: 8 },
    linkText: { color: colors.primaryText, fontSize: 13, fontWeight: '600' },
    warningBox: {
      backgroundColor: colors.warningSurface,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      borderRadius: 10,
      padding: 12,
    },
    warningText: { color: colors.warningText, fontSize: 13, lineHeight: 18 },
    errorBox: {
      backgroundColor: colors.dangerSurface,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 10,
      padding: 12,
    },
    errorText: { color: colors.dangerText, fontSize: 13 },
    successBox: { gap: 12 },
    successText: { color: colors.successText, fontSize: 14, lineHeight: 20 },
  });
