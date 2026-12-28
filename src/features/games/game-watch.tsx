import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { LiveFeed, type FeedGame } from '@/features/feed/live-feed';
import { colors, spacing } from '@/theme/tokens';

import { fetchGameBySlug } from './game-page-api';

/** The feed with one game's streams (P3-APP-09, hi-fi D4), over its game page. */
export function GameWatch({ slug }: { slug: string }) {
  const [found, setFound] = useState<{ slug: string; game: FeedGame | null | 'error' }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    fetchGameBySlug(slug)
      .then((g) => current && setFound({ slug, game: g && { id: g.game_id, name: g.name, slug } }))
      .catch((error) => {
        console.warn('Loading the game failed', error);
        if (current) setFound({ slug, game: 'error' });
      });
    return () => {
      current = false;
    };
  }, [slug, attempt]);

  const game = found?.slug === slug ? found.game : undefined;
  if (game && game !== 'error') return <LiveFeed key={game.id} game={game} />;
  return (
    <View style={styles.center}>
      {game === undefined ? (
        <ActivityIndicator color={colors.text} accessibilityLabel="Loading" />
      ) : (
        <>
          <AppText variant="title" accessibilityRole="header">
            {game === 'error' ? "Couldn't load this game" : "We can't find that game"}
          </AppText>
          {game === 'error' ? (
            <Button
              label="Try again"
              onPress={() => {
                setFound(undefined);
                setAttempt((n) => n + 1);
              }}
            />
          ) : null}
          <Button label="Go to Discover" variant="secondary" onPress={() => router.dismissTo('/discover')} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xl, backgroundColor: colors.background },
});
