import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack } from 'expo-router';
import { useEffect } from 'react';
import { Pressable } from 'react-native';

import { authClosed } from '@/features/auth/sign-up-prompt';
import { colors, fonts, minTouchTarget } from '@/theme/tokens';

/**
 * The auth screens live in their own stack, which is one screen deep (they replace each other), so
 * the native header has nothing of its own to go back to. This button leaves the auth flow.
 */
function BackButton() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Back"
      onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      hitSlop={8}
      style={{ minWidth: minTouchTarget, minHeight: minTouchTarget, justifyContent: 'center' }}>
      <Ionicons name="chevron-back" size={26} color={colors.text} />
    </Pressable>
  );
}

export default function AuthLayout() {
  // Leaving by any route: the back button, a gesture, or the 13+ screen's OK.
  useEffect(() => authClosed, []);
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerTitleStyle: { fontFamily: fonts.displayMedium },
        headerShadowVisible: false,
        headerLeft: () => <BackButton />,
        contentStyle: { backgroundColor: colors.background },
      }}>
      <Stack.Screen name="sign-up" options={{ title: 'Create account' }} />
      <Stack.Screen name="log-in" options={{ title: 'Log in' }} />
      <Stack.Screen name="too-young" options={{ headerShown: false, gestureEnabled: false }} />
    </Stack>
  );
}
