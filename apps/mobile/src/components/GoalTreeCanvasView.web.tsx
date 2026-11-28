import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import { colors } from '@tracci/design-tokens';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type {
  GoalTreeCanvasHandle,
  GoalTreeCanvasProps,
} from './GoalTreeCanvas.tsx';

export type { GoalTreeCanvasHandle, GoalTreeCanvasProps };

const SKIA_WEB_OPTIONS = {
  locateFile: (file: string) => `/${file}`,
};

function SkiaLoadingFallback() {
  return (
    <View style={styles.fallback}>
      <ActivityIndicator size="small" color={colors.accent} />
      <Text style={styles.fallbackText}>Initializing Skia Canvas…</Text>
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
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  fallbackText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
});
