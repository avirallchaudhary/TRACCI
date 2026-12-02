import type { ThemePreference, TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useAuth } from '../../auth/AuthContext.tsx';
import { MoreScreenShell } from '../../components/MoreScreenShell.tsx';
import { SyncStatusBanner } from '../../components/SyncStatusBanner.tsx';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

export default function SettingsScreen() {
  const router = useRouter();
  const {
    status: authStatus,
    session,
    apiConfigured,
    apiClient,
    getValidAccessToken,
    signOut,
    deleteAccount,
  } = useAuth();
  const { colors, preference, mode, setThemePreference } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const [draftDisplayName, setDraftDisplayName] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePhrase, setDeletePhrase] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const isAuthenticated = authStatus === 'authenticated';
  const displayName = draftDisplayName ?? (session?.displayName ?? '');

  const handleSaveProfile = async () => {
    setProfileFeedback(null);
    if (!isAuthenticated || !apiConfigured) {
      setProfileFeedback('Sign in with cloud sync enabled to save your profile.');
      return;
    }
    const token = await getValidAccessToken();
    if (!token) {
      setProfileFeedback('Your session expired. Sign in again to continue.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await apiClient.updateProfile(token, {
        displayName: displayName.trim() || undefined,
      });
      if (!res.ok) {
        setProfileFeedback(res.error.message);
        return;
      }
      setProfileFeedback('Saved.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    setDeleteError(null);
    if (deletePhrase.trim() !== 'DELETE MY ACCOUNT') {
      setDeleteError('Type DELETE MY ACCOUNT exactly to confirm.');
      return;
    }
    setDeleting(true);
    try {
      const res = await deleteAccount(deletePhrase.trim());
      if (!res.ok) {
        setDeleteError(res.message);
        return;
      }
      setShowDeleteModal(false);
      router.replace('/(auth)/welcome');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <MoreScreenShell
      eyebrow="PREFERENCES"
      title="Settings"
      subtitle={
        isAuthenticated
          ? 'Manage appearance, profile details, sync, and account access.'
          : 'Manage appearance, local storage, and your quick guide.'
      }
    >
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Appearance</Text>
        <Text style={styles.muted}>
          Choose Light, Dark, or match your device setting. Active theme:{' '}
          {mode === 'dark' ? 'Dark' : 'Light'}.
        </Text>
        <View style={styles.segmentedRow}>
          {THEME_OPTIONS.map((opt) => {
            const active = preference === opt.value;
            return (
              <Pressable
                key={opt.value}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => void setThemePreference(opt.value)}
                style={[styles.segmentBtn, active && styles.segmentBtnActive]}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <SyncStatusBanner />

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{isAuthenticated ? 'Account' : 'Guest Storage'}</Text>
        {isAuthenticated && session ? (
          <>
            <Text style={styles.infoRow}>Email: {session.email}</Text>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Name</Text>
              <TextInput
                value={displayName}
                onChangeText={setDraftDisplayName}
                placeholder="Optional display name"
                placeholderTextColor={colors.textDim}
                style={styles.input}
                editable={!savingProfile}
              />
            </View>
            {profileFeedback ? <Text style={styles.feedback}>{profileFeedback}</Text> : null}
            <Pressable
              accessibilityRole="button"
              disabled={savingProfile}
              onPress={handleSaveProfile}
              style={[styles.primaryBtn, savingProfile && styles.disabled]}
            >
              <Text style={styles.primaryBtnText}>
                {savingProfile ? 'Saving…' : 'Save Name'}
              </Text>
            </Pressable>
          </>
        ) : (
          <Text style={styles.muted}>
            Your goals, tasks, and preferences are saved locally on this device in Guest Mode.
            Clearing app data or uninstalling TRACCI will permanently delete local data. Cloud
            accounts and cross-device sync are scheduled for the next release.
          </Text>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Guide</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/onboarding')}
          style={styles.secondaryBtn}
        >
          <Text style={styles.secondaryBtnText}>Open Quick Guide</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>{isAuthenticated ? 'Session' : 'Welcome Screen'}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={async () => {
            await signOut();
            router.replace('/(auth)/welcome');
          }}
          style={styles.secondaryBtn}
        >
          <Text style={styles.secondaryBtnText}>
            {isAuthenticated ? 'Sign Out' : 'View Welcome Notice'}
          </Text>
        </Pressable>

        {isAuthenticated && apiConfigured ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setDeletePhrase('');
              setDeleteError(null);
              setShowDeleteModal(true);
            }}
            style={styles.dangerBtn}
          >
            <Text style={styles.dangerBtnText}>Delete Account</Text>
          </Pressable>
        ) : null}
      </View>

      <Modal
        visible={showDeleteModal}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!deleting) setShowDeleteModal(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Delete account?</Text>
            <Text style={styles.modalBody}>
              This permanently removes your account, goals, tasks, and activity log from TRACCI.
              Type DELETE MY ACCOUNT to confirm.
            </Text>
            {deleteError ? <Text style={styles.errorText}>{deleteError}</Text> : null}
            <TextInput
              value={deletePhrase}
              onChangeText={setDeletePhrase}
              placeholder="DELETE MY ACCOUNT"
              placeholderTextColor={colors.textDim}
              autoCapitalize="characters"
              style={styles.input}
              editable={!deleting}
            />
            <View style={styles.modalActions}>
              <Pressable
                disabled={deleting}
                onPress={() => setShowDeleteModal(false)}
                style={styles.secondaryBtn}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={deleting}
                onPress={handleConfirmDeleteAccount}
                style={[styles.dangerBtn, deleting && styles.disabled]}
              >
                {deleting ? (
                  <ActivityIndicator color={colors.dangerText} />
                ) : (
                  <Text style={styles.dangerBtnText}>Delete Permanently</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
    infoRow: { color: colors.textSecondary, fontSize: 13 },
    muted: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    segmentedRow: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      padding: 3,
      gap: 4,
    },
    segmentBtn: {
      flex: 1,
      paddingVertical: 8,
      borderRadius: 8,
      alignItems: 'center',
    },
    segmentBtnActive: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
    },
    segmentText: {
      color: colors.textSecondary,
      fontSize: 13,
      fontWeight: '600',
    },
    segmentTextActive: {
      color: colors.primaryText,
      fontWeight: '700',
    },
    fieldGroup: { gap: 6, marginTop: 4 },
    label: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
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
    feedback: { color: colors.accentText, fontSize: 12, fontWeight: '600' },
    primaryBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    primaryBtnText: { color: colors.textOnPrimary, fontSize: 13, fontWeight: '700' },
    secondaryBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    secondaryBtnText: { color: colors.text, fontSize: 13, fontWeight: '600' },
    dangerBtn: {
      alignSelf: 'flex-start',
      backgroundColor: colors.dangerSurface,
      borderWidth: 1,
      borderColor: colors.dangerBorder,
      borderRadius: 10,
      paddingHorizontal: 14,
      paddingVertical: 10,
    },
    dangerBtnText: { color: colors.dangerText, fontSize: 13, fontWeight: '700' },
    disabled: { opacity: 0.6 },
    modalBackdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      padding: 20,
    },
    modalCard: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: 16,
      padding: 18,
      maxWidth: 440,
      width: '100%',
      alignSelf: 'center',
      gap: 12,
    },
    modalTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
    modalBody: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    errorText: { color: colors.dangerText, fontSize: 12 },
    modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  });
