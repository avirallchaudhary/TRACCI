import type { TracciColors } from '@tracci/design-tokens';
import Constants from 'expo-constants';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuth } from '../../auth/AuthContext.tsx';
import { MoreScreenShell } from '../../components/MoreScreenShell.tsx';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

export default function HelpAndFeedbackScreen() {
  const { status: authStatus, apiConfigured, apiClient, getValidAccessToken } = useAuth();
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [category, setCategory] = useState<'bug' | 'feature' | 'feedback' | 'security'>('feedback');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [errorNote, setErrorNote] = useState<string | null>(null);

  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  const handleSubmit = async () => {
    setStatusNote(null);
    setErrorNote(null);
    if (subject.trim().length < 3 || message.trim().length < 5) {
      setErrorNote('Please add a brief subject and at least a few words in the message.');
      return;
    }
    if (authStatus !== 'authenticated' || !apiConfigured) {
      setErrorNote('Sign in with cloud sync enabled to send feedback directly.');
      return;
    }
    const token = await getValidAccessToken();
    if (!token) {
      setErrorNote('Your session expired. Sign in again to submit.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiClient.submitFeedback(token, {
        category,
        subject: subject.trim(),
        description: message.trim(),
        appVersion,
        platform: Platform.OS,
      });
      if (!res.ok) {
        setErrorNote(res.error.message);
        return;
      }
      setSubject('');
      setMessage('');
      setStatusNote(`Sent (ref ${res.data.id}). Thank you for the feedback.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <MoreScreenShell
      eyebrow="SUPPORT"
      title="Help & Feedback"
      subtitle={`Version ${appVersion} (${Platform.OS})`}
    >
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Tips</Text>
        <Text style={styles.bodyText}>
          • Open any goal card to zoom, pan, add steps, and update progress.
        </Text>
        <Text style={styles.bodyText}>
          • Required children calculate goal progress; optional tasks stay separate.
        </Text>
        <Text style={styles.bodyText}>
          • Circular prerequisites are automatically blocked before saving.
        </Text>
        <Text style={styles.bodyText}>
          • Deleting a parent previews affected children before making changes.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Beta Feedback</Text>
        {authStatus === 'authenticated' && apiConfigured ? (
          <>
            <View style={styles.chipRow}>
              {(['feedback', 'bug', 'feature', 'security'] as const).map((cat) => (
                <Pressable
                  key={cat}
                  onPress={() => setCategory(cat)}
                  style={[styles.chip, category === cat && styles.chipActive]}
                >
                  <Text style={[styles.chipText, category === cat && styles.chipTextActive]}>
                    {cat.toUpperCase()}
                  </Text>
                </Pressable>
              ))}
            </View>

            <TextInput
              value={subject}
              onChangeText={setSubject}
              placeholder="Subject"
              placeholderTextColor={colors.textDim}
              style={styles.input}
              editable={!busy}
            />

            <TextInput
              value={message}
              onChangeText={setMessage}
              multiline
              numberOfLines={4}
              placeholder="Tell us what happened or what could work better…"
              placeholderTextColor={colors.textDim}
              style={styles.textarea}
              editable={!busy}
            />

            {errorNote ? <Text style={styles.errorText}>{errorNote}</Text> : null}
            {statusNote ? <Text style={styles.successText}>{statusNote}</Text> : null}

            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={handleSubmit}
              style={[styles.primaryBtn, busy && styles.disabled]}
            >
              {busy ? (
                <ActivityIndicator color={colors.textOnPrimary} />
              ) : (
                <Text style={styles.primaryBtnText}>Send</Text>
              )}
            </Pressable>
          </>
        ) : (
          <Text style={styles.bodyText}>
            In-app cloud feedback submission is deferred alongside cloud accounts to the next
            release. Please share bugs or suggestions via the V1 Beta Test Checklist &amp; Feedback
            template or the project issue tracker.
          </Text>
        )}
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
      gap: 10,
    },
    cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
    bodyText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 8,
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    chipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    chipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
    chipTextActive: { color: colors.primaryText },
    input: {
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.text,
      fontSize: 14,
    },
    textarea: {
      minHeight: 100,
      textAlignVertical: 'top',
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 10,
      padding: 12,
      color: colors.text,
      fontSize: 14,
    },
    primaryBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingHorizontal: 18,
      paddingVertical: 11,
    },
    primaryBtnText: { color: colors.textOnPrimary, fontSize: 14, fontWeight: '700' },
    disabled: { opacity: 0.6 },
    errorText: { color: colors.dangerText, fontSize: 12 },
    successText: { color: colors.successText, fontSize: 12 },
  });
