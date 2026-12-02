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

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { sendPasswordReset } = useAuth();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await sendPasswordReset(email);
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      setSent(true);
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
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.backLink}>
          <Text style={styles.backText}>← Back</Text>
        </Pressable>

        <Text style={styles.title}>Reset password</Text>
        <Text style={styles.subtitle}>
          Enter your account email and we will send you a link to set a new password.
        </Text>

        {errorMessage ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {sent ? (
          <View style={styles.successBox}>
            <Text style={styles.successText}>
              If an account exists for that email, a reset link has been sent. Open it on this
              device to choose a new password.
            </Text>
          </View>
        ) : null}

        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor={colors.textDim}
            style={styles.input}
            editable={!busy}
          />
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={handleSubmit}
          style={[styles.primaryButton, busy && styles.disabled]}
        >
          {busy ? (
            <ActivityIndicator color={colors.textOnPrimary} />
          ) : (
            <Text style={styles.primaryButtonText}>Send Reset Link</Text>
          )}
        </Pressable>
      </View>
    </ScrollView>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20 },
    container: { width: '100%', maxWidth: 420, alignSelf: 'center', gap: 14 },
    backLink: { alignSelf: 'flex-start', paddingVertical: 4 },
    backText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
    title: { color: colors.text, fontSize: 26, fontWeight: '800' },
    subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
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
    disabled: { opacity: 0.6 },
    errorBox: {
      backgroundColor: colors.dangerSurface,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 10,
      padding: 12,
    },
    errorText: { color: colors.dangerText, fontSize: 13 },
    successBox: {
      backgroundColor: colors.successSurface,
      borderWidth: 1,
      borderColor: colors.successBorder,
      borderRadius: 10,
      padding: 12,
    },
    successText: { color: colors.successText, fontSize: 13, lineHeight: 19 },
  });
