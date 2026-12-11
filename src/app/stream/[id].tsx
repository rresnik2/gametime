import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { resolveStreamLink } from '@/features/share/share-stream';
import { colors, spacing } from '@/theme/tokens';

/**
 * A shared stream link, `/stream/<id>` (P3-APP-12). A live stream opens in the Live tab's feed
 * (which scrolls to it or adds it on top); an ended one opens its streamer's profile instead.
 * `replace`, so Back doesn't return to this hand-off screen.
 */
export default function StreamLinkScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    resolveStreamLink(id)
      .then((target) => {
        if (cancelled) return;
        if (target.kind === 'live') router.replace({ pathname: '/', params: { stream: target.streamId } });
        else if (target.kind === 'profile') router.replace({ pathname: '/u/[username]', params: { username: target.username } });
        else setFailed(true);
      })
      .catch((error) => {
        console.warn('Opening a shared stream failed', error);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      {failed ? (
        <View style={styles.message}>
          <AppText variant="title">Stream not found</AppText>
          <AppText color="textSecondary">This link doesn&apos;t match a stream. See who&apos;s live now instead.</AppText>
          <Button label="Go to Live" onPress={() => router.replace('/')} />
        </View>
      ) : (
        <ActivityIndicator accessibilityLabel="Opening the stream" color={colors.primary} />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  message: { gap: spacing.md, padding: spacing.xl, maxWidth: 400, width: '100%' },
});
