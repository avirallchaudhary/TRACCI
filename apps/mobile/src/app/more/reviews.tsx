import type { TracciColors } from '@tracci/design-tokens';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../../auth/AuthContext.tsx';
import { MoreScreenShell } from '../../components/MoreScreenShell.tsx';
import { useGoalWorkspace } from '../../state/GoalWorkspaceContext';
import { deriveReviewQueue } from '../../state/workspaceInsights.ts';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

export default function ReviewsScreen() {
  const router = useRouter();
  const { status: authStatus, apiConfigured } = useAuth();
  const { goalOrder, goalsById, auditEvents, refreshAuditEvents } = useGoalWorkspace();
  const { colors, statusTokens } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const reviewItems = useMemo(
    () => deriveReviewQueue(goalOrder, goalsById),
    [goalOrder, goalsById],
  );

  useEffect(() => {
    if (authStatus === 'authenticated' && apiConfigured) {
      void refreshAuditEvents();
    }
  }, [authStatus, apiConfigured, refreshAuditEvents]);

  return (
    <MoreScreenShell
      eyebrow="REVIEWS"
      title="Reviews & History"
      subtitle="Pending approvals, recent rejections, and workspace activity."
    >
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Needs review ({reviewItems.length})</Text>
        {reviewItems.length === 0 ? (
          <Text style={styles.muted}>
            No items are waiting for approval or revision.
          </Text>
        ) : (
          reviewItems.map((item) => (
            <Pressable
              key={`${item.goalId}:${item.nodeId}`}
              accessibilityRole="button"
              onPress={() =>
                router.push({
                  pathname: '/goals/[goalId]',
                  params: { goalId: item.goalId, focusNodeId: item.nodeId },
                })
              }
              style={styles.row}
            >
              <View style={styles.rowMain}>
                <Text style={styles.rowTitle}>{item.title}</Text>
                <Text style={styles.rowSub}>
                  {item.goalTitle} · {statusTokens[item.status].label}
                </Text>
                {item.rejectionReason ? (
                  <Text style={styles.rejectionText}>Note: {item.rejectionReason}</Text>
                ) : null}
              </View>
              <Text style={styles.openText}>Open →</Text>
            </Pressable>
          ))
        )}
      </View>

      <View style={styles.card}>
        <View style={styles.headerRow}>
          <Text style={styles.cardTitle}>Activity log</Text>
          {authStatus === 'authenticated' && apiConfigured ? (
            <Pressable onPress={() => void refreshAuditEvents()}>
              <Text style={styles.refreshText}>Refresh</Text>
            </Pressable>
          ) : null}
        </View>

        {authStatus !== 'authenticated' || !apiConfigured ? (
          <Text style={styles.muted}>
            Cross-device cloud activity logs are scheduled for the next release. Pending approvals
            and rejected items above remain stored locally on this device.
          </Text>
        ) : auditEvents.length === 0 ? (
          <Text style={styles.muted}>No recent cloud activity recorded.</Text>
        ) : (
          auditEvents.slice(0, 20).map((evt) => (
            <View key={evt.id} style={styles.auditRow}>
              <Text style={styles.auditAction}>{evt.eventType}</Text>
              <Text style={styles.auditMeta}>
                Goal {evt.goalId}
                {evt.nodeId ? ` · Node ${evt.nodeId}` : ''} · {evt.createdAt}
              </Text>
            </View>
          ))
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
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    cardTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
    muted: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
    refreshText: { color: colors.primaryText, fontSize: 13, fontWeight: '700' },
    row: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 10,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    rowMain: { flex: 1, minWidth: 0, gap: 2 },
    rowTitle: { color: colors.text, fontSize: 14, fontWeight: '600' },
    rowSub: { color: colors.textDim, fontSize: 12 },
    rejectionText: { color: colors.dangerText, fontSize: 12 },
    openText: { color: colors.primaryText, fontSize: 13, fontWeight: '700' },
    auditRow: {
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: colors.border,
      gap: 2,
    },
    auditAction: { color: colors.text, fontSize: 13, fontWeight: '700' },
    auditMeta: { color: colors.textDim, fontSize: 11 },
  });
