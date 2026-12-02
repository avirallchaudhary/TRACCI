import { Stack } from 'expo-router';
import React from 'react';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

export default function MoreStackLayout() {
  const { colors } = useAppTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
