import type { TracciColors } from '@tracci/design-tokens';
import { Tabs } from 'expo-router';
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../theme/ThemeContext.tsx';

function TabGlyph({
  label,
  focused,
  colors,
}: {
  label: string;
  focused: boolean;
  colors: TracciColors;
}) {
  return (
    <View
      style={[
        styles.glyphBox,
        {
          borderColor: focused ? colors.primaryBorder : colors.border,
          backgroundColor: focused ? colors.primarySoft : colors.surfaceMuted,
        },
      ]}
    >
      <Text
        style={[
          styles.glyphText,
          { color: focused ? colors.primaryText : colors.textDim },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

/** Primary 5-tab navigation shell: Home, Goals, Schedule, AI, More. */
export default function MainTabsLayout() {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const bottomInset = Math.max(insets.bottom, 10);

  const tabBarStyle = useMemo(
    () => ({
      backgroundColor: colors.surface,
      borderTopColor: colors.border,
      borderTopWidth: 1,
      minHeight: 58 + bottomInset,
      paddingTop: 6,
      paddingBottom: bottomInset,
    }),
    [colors.surface, colors.border, bottomInset],
  );

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textDim,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ focused }) => (
            <TabGlyph label="H" focused={focused} colors={colors} />
          ),
        }}
      />
      <Tabs.Screen
        name="goals"
        options={{
          title: 'Goals',
          tabBarIcon: ({ focused }) => (
            <TabGlyph label="G" focused={focused} colors={colors} />
          ),
        }}
      />
      <Tabs.Screen
        name="schedule"
        options={{
          title: 'Schedule',
          tabBarIcon: ({ focused }) => (
            <TabGlyph label="S" focused={focused} colors={colors} />
          ),
        }}
      />
      <Tabs.Screen
        name="ai"
        options={{
          title: 'AI',
          tabBarIcon: ({ focused }) => (
            <TabGlyph label="AI" focused={focused} colors={colors} />
          ),
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ focused }) => (
            <TabGlyph label="+" focused={focused} colors={colors} />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  glyphBox: {
    width: 24,
    height: 22,
    borderRadius: 6,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyphText: {
    fontSize: 10,
    fontWeight: '800',
  },
});
