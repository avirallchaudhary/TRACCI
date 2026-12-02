import { Redirect } from 'expo-router';
import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthContext.tsx';
import { useAppTheme } from '../theme/ThemeContext.tsx';

/** Root entry router that directs visitors based on active auth or offline guest state. */
export default function IndexRoute() {
  const { status, recoveryAccessToken } = useAuth();
  const { colors } = useAppTheme();

  if (status === 'loading') {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (recoveryAccessToken) {
    return <Redirect href="/(auth)/reset-password" />;
  }

  if (status === 'authenticated' || status === 'local_guest') {
    return <Redirect href="/(tabs)" />;
  }

  return <Redirect href="/(auth)/welcome" />;
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
