import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '../theme/ThemeContext.tsx';
import type {
  GoalTreeCanvasHandle,
  GoalTreeCanvasProps,
} from './GoalTreeCanvas.tsx';

export type { GoalTreeCanvasHandle, GoalTreeCanvasProps };

const SKIA_WEB_OPTIONS = {
  locateFile: (file: string) => `/${file}`,
};

function SkiaLoadingFallback() {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.fallback, { backgroundColor: colors.background }]}>
      <ActivityIndicator size="small" color={colors.accent} />
      <Text style={[styles.fallbackText, { color: colors.textSecondary }]}>
        Loading canvas…
      </Text>
    </View>
  );
}

/**
 * Web-only wrapper that initializes CanvasKit WASM via WithSkiaWeb
 * before lazily importing GoalTreeCanvas and bundled Skia fonts.
 */
export function GoalTreeCanvasView(props: GoalTreeCanvasProps) {
  return (
    <WithSkiaWeb
      opts={SKIA_WEB_OPTIONS}
      fallback={<SkiaLoadingFallback />}
      getComponent={() => import('./GoalTreeCanvas')}
      componentProps={props}
    />
  );
}

const styles = StyleSheet.create({
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  fallbackText: {
    fontSize: 13,
    fontWeight: '600',
  },
});
