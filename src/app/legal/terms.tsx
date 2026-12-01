import { Stack } from 'expo-router';
import { ScrollView, StyleSheet } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { colors, fonts, spacing } from '@/theme/tokens';

/**
 * Placeholder until the real terms and community guidelines are written (P2-DES-03, #34).
 * Sign-up links here so the agreement step works end to end.
 */
export default function TermsScreen() {
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: 'Terms and Community Guidelines',
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.displayMedium },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
        }}
      />
      <ScrollView contentContainerStyle={styles.body}>
        <AppText variant="heading">Draft</AppText>
        <AppText color="textSecondary">
          GameTime&apos;s terms of service and community guidelines are being written (ticket P2-DES-03). The
          short version: you must be 13 or older to use GameTime and 16 or older to stream; be kind in chat;
          don&apos;t stream or post anything illegal, hateful, sexual or violent; and report anything that
          breaks these rules.
        </AppText>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  body: { padding: spacing.xl, gap: spacing.md, maxWidth: 640, width: '100%', alignSelf: 'center' },
});
