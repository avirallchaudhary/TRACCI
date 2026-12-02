import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signIn, sessionExpiredMessage, authConfigured } = useAuth();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async () => {
    setBusy(true);
    setErrorMessage(null);
    try {
      const res = await signIn({ email, password });
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      router.replace('/(tabs)');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.screen}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: Math.max(insets.top, 20) + 12, paddingBottom: Math.max(insets.bottom, 24) },
        ]}
      >
        <View style={styles.container}>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.back()}
            style={styles.backLink}
          >
            <Text style={styles.backText}>← Back</Text>
          </Pressable>

          <Text style={styles.title}>Sign in</Text>
          <Text style={styles.subtitle}>
            Sign in to sync your goal trees and account settings across devices.
          </Text>

          {sessionExpiredMessage ? (
            <View style={styles.warningBox}>
              <Text style={styles.warningText}>{sessionExpiredMessage}</Text>
            </View>
          ) : null}

          {!authConfigured ? (
            <View style={styles.warningBox}>
              <Text style={styles.warningText}>
                Cloud sign-in is unavailable in this build. Go back to continue in offline mode.
              </Text>
            </View>
          ) : null}

          {errorMessage ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMessage}</Text>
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

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordRow}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                placeholder="Enter your password"
                placeholderTextColor={colors.textDim}
                style={[styles.input, styles.passwordInput]}
                editable={!busy}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowPassword((prev) => !prev)}
                style={styles.toggleBtn}
              >
                <Text style={styles.toggleText}>{showPassword ? 'Hide' : 'Show'}</Text>
              </Pressable>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={handleSubmit}
            style={({ pressed }) => [
              styles.primaryButton,
              busy && styles.disabled,
              pressed && styles.pressed,
            ]}
          >
            {busy ? (
              <ActivityIndicator color={colors.textOnPrimary} />
            ) : (
              <Text style={styles.primaryButtonText}>Sign In</Text>
            )}
          </Pressable>

          <View style={styles.footerRow}>
            <Pressable onPress={() => router.push('/(auth)/forgot-password')}>
              <Text style={styles.linkText}>Forgot password?</Text>
            </Pressable>
            <Pressable onPress={() => router.replace('/(auth)/signup')}>
              <Text style={styles.linkText}>Create account</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
    passwordRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    passwordInput: { flex: 1 },
    toggleBtn: {
      paddingHorizontal: 12,
      paddingVertical: 12,
      backgroundColor: colors.surfaceMuted,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
    },
    toggleText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
    primaryButton: {
      backgroundColor: colors.primary,
      borderRadius: 12,
      paddingVertical: 14,
      alignItems: 'center',
      marginTop: 4,
    },
    primaryButtonText: { color: colors.textOnPrimary, fontSize: 15, fontWeight: '700' },
    disabled: { opacity: 0.6 },
    pressed: { opacity: 0.85 },
    footerRow: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4 },
    linkText: { color: colors.primaryText, fontSize: 13, fontWeight: '600' },
    errorBox: {
      backgroundColor: colors.dangerSurface,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 10,
      padding: 12,
    },
    errorText: { color: colors.dangerText, fontSize: 13, lineHeight: 18 },
    warningBox: {
      backgroundColor: colors.warningSurface,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      borderRadius: 10,
      padding: 12,
    },
    warningText: { color: colors.warningText, fontSize: 12, lineHeight: 18 },
  });
