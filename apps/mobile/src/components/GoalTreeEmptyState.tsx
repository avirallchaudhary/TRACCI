import type { TracciColors } from '@tracci/design-tokens';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext.tsx';

export interface GoalTreeEmptyStateProps {
  badge?: string;
  title: string;
  body: string;
  primaryLabel?: string;
  onPrimaryPress?: () => void;
  secondaryLabel?: string;
  onSecondaryPress?: () => void;
  tone?: 'default' | 'danger';
}

/** Clean card displayed for empty, missing-goal, or recovery states. */
export function GoalTreeEmptyState({
  badge = 'TRACCI',
  title,
  body,
  primaryLabel,
  onPrimaryPress,
  secondaryLabel,
  onSecondaryPress,
  tone = 'default',
}: GoalTreeEmptyStateProps) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isDanger = tone === 'danger';

  return (
    <View style={styles.container}>
      <View style={[styles.card, isDanger && styles.cardDanger]}>
        <View style={[styles.badge, isDanger && styles.badgeDanger]}>
          <Text style={[styles.badgeText, isDanger && styles.badgeTextDanger]}>
            {badge}
          </Text>
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>

        {primaryLabel && onPrimaryPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={primaryLabel}
            onPress={onPrimaryPress}
            style={({ pressed }) => [
              styles.cta,
              isDanger && styles.ctaDanger,
              pressed && styles.ctaPressed,
            ]}
          >
            <Text style={styles.ctaText}>{primaryLabel}</Text>
          </Pressable>
        ) : null}

        {secondaryLabel && onSecondaryPress ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={secondaryLabel}
            onPress={onSecondaryPress}
            style={({ pressed }) => [
              styles.secondaryCta,
              pressed && styles.ctaPressed,
            ]}
          >
            <Text style={styles.secondaryCtaText}>{secondaryLabel}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const createStyles = (colors: TracciColors) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
    },
    card: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 24,
      alignItems: 'flex-start',
      gap: 12,
    },
    cardDanger: {
      borderColor: colors.dangerBorder,
    },
    badge: {
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 6,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primaryBorder,
    },
    badgeDanger: {
      backgroundColor: colors.dangerSurface,
      borderColor: colors.dangerBorder,
    },
    badgeText: {
      color: colors.primaryText,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 1.1,
    },
    badgeTextDanger: {
      color: colors.dangerText,
    },
    title: {
      color: colors.text,
      fontSize: 20,
      fontWeight: '700',
    },
    body: {
      color: colors.textSecondary,
      fontSize: 14,
      lineHeight: 20,
    },
    cta: {
      marginTop: 6,
      width: '100%',
      backgroundColor: colors.primary,
      borderRadius: 10,
      paddingVertical: 12,
      paddingHorizontal: 16,
      alignItems: 'center',
    },
    ctaDanger: {
      backgroundColor: colors.danger,
    },
    ctaPressed: {
      opacity: 0.85,
    },
    ctaText: {
      color: colors.textOnPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    secondaryCta: {
      width: '100%',
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingVertical: 11,
      paddingHorizontal: 16,
      alignItems: 'center',
    },
    secondaryCtaText: {
      color: colors.textSecondary,
      fontSize: 14,
      fontWeight: '600',
    },
  });
