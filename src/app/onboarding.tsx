import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { useAuth } from '@/features/auth/session';
import { completeOnboarding, getLocalFavorites, MIN_FAVORITES, setLocalFavorites } from '@/features/favorites/store';
import { fetchGames, type Game } from '@/features/games/api';
import { GameTile } from '@/features/onboarding/game-tile';
import { colors, minTouchTarget, spacing } from '@/theme/tokens';

const COLUMNS = 3;
const MAX_WIDTH = 480;

type Load = { status: 'loading' } | { status: 'error' } | { status: 'ready'; games: Game[] };

/**
 * O2 in the wireframes (P2-APP-03): pick 3+ favorite games, then land in the feed. No account
 * and no skip (decision 023, question 2). Picks stay on the device (decision 004).
 */
export default function OnboardingScreen() {
  const { session } = useAuth();
  // Set when a shared stream link (P3-APP-12) brought a first-time visitor here: open it after.
  const { stream } = useLocalSearchParams<{ stream?: string }>();
  const { width } = useWindowDimensions();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [picked, setPicked] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  const loadGames = useCallback(() => {
    setLoad({ status: 'loading' });
    fetchGames()
      .then((games) => setLoad({ status: 'ready', games }))
      .catch(() => setLoad({ status: 'error' }));
  }, []);

  useEffect(() => {
    // Fetching is the point of this effect; the state updates arrive after the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadGames();
    getLocalFavorites()
      .then(setPicked)
      .catch(() => undefined);
  }, [loadGames]);

  const games = useMemo(() => {
    if (load.status !== 'ready') return [];
    const q = query.trim().toLowerCase();
    return q ? load.games.filter((g) => g.name.toLowerCase().includes(q)) : load.games;
  }, [load, query]);

  // Signed-in users already have an account and favorites; they go straight to the feed.
  if (session) return <Redirect href="/" />;

  const contentWidth = Math.min(width, MAX_WIDTH) - spacing.xl * 2;
  const tileSize = Math.floor((contentWidth - spacing.sm * (COLUMNS - 1)) / COLUMNS);
  const missing = MIN_FAVORITES - picked.length;

  function toggle(id: string) {
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  }

  async function start() {
    setSaving(true);
    setSaveFailed(false);
    try {
      await setLocalFavorites(picked);
      await completeOnboarding();
    } catch (error) {
      console.warn('Saving favorite games failed', error);
      setSaveFailed(true);
      return;
    } finally {
      setSaving(false);
    }
    router.replace(stream ? { pathname: '/', params: { stream } } : '/');
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={[styles.column, { width: Math.min(width, MAX_WIDTH) }]}>
        <View style={styles.top}>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/auth/log-in')}
            hitSlop={spacing.sm}
            style={styles.login}>
            <AppText variant="bodyStrong" color="primary">
              Log in
            </AppText>
          </Pressable>
        </View>
        <AppText variant="display" accessibilityRole="header">
          What do you play?
        </AppText>
        <AppText color="textSecondary">Pick 3 or more. We&apos;ll find live streams for them.</AppText>
        <TextField label="Search games" value={query} onChangeText={setQuery} placeholder="Search games" autoCapitalize="none" />

        {load.status === 'error' ? (
          <View style={styles.message}>
            <AppText>Couldn&apos;t load games</AppText>
            <Button label="Retry" variant="secondary" onPress={loadGames} />
          </View>
        ) : load.status === 'loading' ? (
          <View style={styles.grid} accessibilityLabel="Loading games">
            {Array.from({ length: 9 }, (_, i) => (
              <View key={i} style={[styles.skeleton, { width: tileSize, height: tileSize }]} />
            ))}
          </View>
        ) : (
          <FlatList
            data={games}
            keyExtractor={(g) => g.id}
            numColumns={COLUMNS}
            columnWrapperStyle={styles.row}
            contentContainerStyle={styles.list}
            style={styles.flex}
            renderItem={({ item }) => (
              <GameTile game={item} size={tileSize} selected={picked.includes(item.id)} onPress={() => toggle(item.id)} />
            )}
            ListEmptyComponent={
              <AppText color="textSecondary" style={styles.message}>
                No games match &quot;{query}&quot;.
              </AppText>
            }
          />
        )}

        <View style={styles.footer}>
          <AppText variant="caption" color="textSecondary" accessibilityLiveRegion="polite">
            {picked.length} picked
          </AppText>
          {saveFailed ? (
            <AppText variant="caption" color="live" accessibilityLiveRegion="assertive">
              Couldn&apos;t save your picks on this device. Try again.
            </AppText>
          ) : null}
          <Button
            label={missing > 0 ? `Pick ${missing} more` : 'Start watching'}
            disabled={missing > 0 || saving}
            onPress={start}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background, alignItems: 'center' },
  column: { flex: 1, paddingHorizontal: spacing.xl, gap: spacing.md },
  flex: { flex: 1 },
  top: { flexDirection: 'row', justifyContent: 'flex-end', minHeight: minTouchTarget },
  login: { minHeight: minTouchTarget, justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  skeleton: { borderRadius: 12, backgroundColor: colors.surfaceRaised },
  row: { gap: spacing.sm },
  list: { gap: spacing.sm, paddingBottom: spacing.md },
  message: { gap: spacing.md, paddingVertical: spacing.xl, alignItems: 'flex-start' },
  footer: { gap: spacing.xs, paddingVertical: spacing.md },
});
