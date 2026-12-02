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

export default function SignUpScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { signUp, authConfigured } = useAuth();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingConfirmationEmail, setPendingConfirmationEmail] = useState<string | null>(null);

  const handleSubmit = async () => {
    setErrorMessage(null);
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await signUp({
        email,
        password,
        displayName: displayName.trim() || undefined,
      });
      if (!res.ok) {
        setErrorMessage(res.error.message);
        return;
      }
      if (res.data.requiresEmailConfirmation) {
        setPendingConfirmationEmail(res.data.email);
        return;
      }
      router.replace('/onboarding');
    } finally {
      setBusy(false);
    }
  };

  if (pendingConfirmationEmail) {
    return (
      <View
        style={[
          styles.screen,
          styles.centeredContainer,
          { paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 20) },
        ]}
      >
        <View style={styles.container}>
          <Text style={styles.title}>Check your email</Text>
          <Text style={styles.subtitle}>
            We sent a confirmation link to {pendingConfirmationEmail}. Verify your email address,
            then sign in to open TRACCI.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace('/(auth)/login')}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryButtonText}>Go to Sign In</Text>
          </Pressable>
        </View>
      </View>
    );
  }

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

          <Text style={styles.title}>Create account</Text>
          <Text style={styles.subtitle}>
            Save your goals in the cloud and keep your progress synced.
          </Text>

          {!authConfigured ? (
            <View style={styles.warningBox}>
              <Text style={styles.warningText}>
                Cloud sign-up requires Supabase configuration in this build. Go back to use offline
                mode.
              </Text>
            </View>
          ) : null}

          {errorMessage ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMessage}</Text>
            </View>
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Name (optional)</Text>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Your name"
              placeholderTextColor={colors.textDim}
              style={styles.input}
              editable={!busy}
            />
          </View>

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
            <Text style={styles.label}>Password (min 8 characters)</Text>
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder="At least 8 characters"
              placeholderTextColor={colors.textDim}
              style={styles.input}
              editable={!busy}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Confirm password</Text>
            <TextInput
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry
              autoCapitalize="none"
              placeholder="Re-enter password"
              placeholderTextColor={colors.textDim}
              style={styles.input}
              editable={!busy}
            />
          </View>

          <Text style={styles.termsHint}>
            By creating an account, you agree to the{' '}
            <Text style={styles.inlineLink} onPress={() => router.push('/more/legal')}>
              Privacy Policy &amp; Terms
            </Text>
            .
          </Text>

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
              <Text style={styles.primaryButtonText}>Create Account</Text>
            )}
          </Pressable>

          <View style={styles.footerRow}>
            <Text style={styles.mutedText}>Already have an account?</Text>
            <Pressable onPress={() => router.replace('/(auth)/login')}>
              <Text style={styles.linkText}>Sign In</Text>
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
    centeredContainer: { justifyContent: 'center', paddingHorizontal: 20 },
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
    termsHint: { color: colors.textDim, fontSize: 12, lineHeight: 18 },
    inlineLink: { color: colors.primaryText, textDecorationLine: 'underline' },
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
    footerRow: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: 4 },
    mutedText: { color: colors.textSecondary, fontSize: 13 },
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
