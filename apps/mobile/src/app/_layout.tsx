import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../auth/AuthContext.tsx';
import { GoalWorkspaceProvider } from '../state/GoalWorkspaceContext';
import { ThemeProvider, useAppTheme } from '../theme/ThemeContext.tsx';

function AuthGateNavigator() {
  const { status, recoveryAccessToken } = useAuth();
  const { colors, mode } = useAppTheme();
  const segments: readonly string[] = useSegments();
  const router = useRouter();

  const seg0 = segments[0] ?? '';
  const seg1 = segments[1] ?? '';

  useEffect(() => {
    if (status === 'loading') {
      return;
    }

    const inAuthGroup = seg0 === '(auth)';
    const isResetRoute = inAuthGroup && seg1 === 'reset-password';
    const isPublicLegalRoute = seg0 === 'more' && seg1 === 'legal';

    if (recoveryAccessToken) {
      if (!isResetRoute) {
        router.replace('/(auth)/reset-password');
      }
      return;
    }

    if (status === 'unauthenticated') {
      if (!inAuthGroup && !isPublicLegalRoute) {
        router.replace('/(auth)/welcome');
      }
      return;
    }

    if ((status === 'authenticated' || status === 'local_guest') && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [status, recoveryAccessToken, seg0, seg1, router]);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />
      {status === 'loading' ? (
        <View
          style={[styles.loadingOverlay, { backgroundColor: colors.background }]}
          pointerEvents="auto"
        >
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : null}
    </View>
  );
}

/** Root Expo Router layout hosting AuthProvider, ThemeProvider, GoalWorkspaceProvider, and AuthGate. */
export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AuthProvider>
          <ThemeProvider>
            <GoalWorkspaceProvider>
              <AuthGateNavigator />
            </GoalWorkspaceProvider>
          </ThemeProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
