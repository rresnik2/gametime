import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { formatViewerCount, LivePill } from '@/components/ui/live-pill';
import type { DiscoverGame, LiveStream } from '@/features/discover/api';
import { useFavoriteGame } from '@/features/favorites/use-favorite-game';
import { lastLiveLabel } from '@/features/feed/feed-list';
import { usePlaybackAllowed } from '@/features/feed/use-playback-allowed';
import { useUsuallyLive } from '@/features/feed/usually-live';
import { usePolled, useViewerKey } from '@/hooks/use-polled';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import { fetchGamePage } from './game-page-api';

const MAX_WIDTH = 960;

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/discover');
}

/**
 * A game's page (P3-APP-09, hi-fi D3 and D3b): its live streams, which open the feed filtered to
 * the game, "Play it" for GameTime's own games, and the way to stream it yourself.
 */
export function GamePage({ slug }: { slug: string }) {
  const insets = useSafeAreaInsets();
  const viewer = useViewerKey();
  const page = usePolled(viewer && `${viewer}:${slug}`, usePlaybackAllowed(), () => fetchGamePage(slug));
  const data = page.data;
  const nobodyLive = !!data && data.streams.length === 0;
  const usuallyLive = useUsuallyLive(nobodyLive, data?.game.game_id);

  const top = { paddingTop: insets.top + spacing.sm };
  if (!data) {
    return (
      <View style={[styles.screen, styles.column, top]}>
        <BackButton />
        {page.status === 'loading' ? (
          <View style={styles.section} accessibilityLabel="Loading the game">
            <View style={[styles.skeleton, { height: 120 }]} />
            {[0, 1, 2].map((i) => (
              <View key={i} testID="row-skeleton" style={[styles.skeleton, { height: 72 }]} />
            ))}
          </View>
        ) : page.status === 'error' ? (
          <Card title="Couldn't load this game" body="Check your connection and try again.">
            <Button label="Try again" variant="secondary" onPress={page.retry} />
          </Card>
        ) : (
          <Card title="We can't find that game" body="The link may be old or mistyped.">
            <Button label="Go to Discover" variant="secondary" onPress={() => router.dismissTo('/discover')} />
          </Card>
        )}
      </View>
    );
  }

  const { game, streams, live, watching } = data;
  // `dismissTo` returns to the tabs already in the stack (see `watchLive`).
  const goLive = () => router.dismissTo({ pathname: '/go-live', params: { game: game.game_id } });

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}
      refreshControl={<RefreshControl refreshing={page.refreshing} onRefresh={page.refresh} tintColor={colors.text} />}>
      {/* The game's color at 35% over the background keeps white text above 4.5:1. */}
      <View style={[top, { backgroundColor: `${game.color}59` }]}>
        <View style={[styles.column, styles.header]}>
          <BackButton />
          <View style={styles.titleRow}>
            {game.cover_art_url ? <Image source={{ uri: game.cover_art_url }} style={styles.cover} contentFit="cover" /> : null}
            <View style={styles.flex}>
              <AppText variant="display" accessibilityRole="header">
                {game.name}
              </AppText>
              <View style={styles.counts}>
                {live > 0 ? <View style={styles.dot} /> : null}
                <AppText variant="caption">
                  {live > 0 ? `${live} live · ${formatViewerCount(watching)} watching` : 'No one live'}
                </AppText>
              </View>
            </View>
          </View>
          <Actions game={game} />
        </View>
      </View>

      <View style={[styles.column, styles.body]}>
        {nobodyLive ? (
          <>
            <Card title={`Nobody's playing ${game.name} right now`} body="Check back soon, or be the first.">
              <Button label={`Go live with ${game.name}`} onPress={goLive} />
            </Card>
            {usuallyLive.rows.length > 0 ? (
              <View style={styles.section}>
                <AppText variant="heading" accessibilityRole="header">
                  Usually live
                </AppText>
                {usuallyLive.rows.map((row) => (
                  <Pressable
                    key={row.streamer_id}
                    accessibilityRole="link"
                    accessibilityLabel={`${row.streamer_username}, ${lastLiveLabel(row.last_live_at, new Date())}`}
                    onPress={() => router.push({ pathname: '/u/[username]', params: { username: row.streamer_username } })}
                    style={({ pressed }) => [styles.person, pressed && styles.pressed]}>
                    <Avatar username={row.streamer_username} uri={row.streamer_avatar_url} size={36} />
                    <View style={styles.flex}>
                      <AppText variant="bodyStrong" numberOfLines={1}>
                        {row.streamer_username}
                      </AppText>
                      <AppText variant="caption" color="textSecondary">
                        {lastLiveLabel(row.last_live_at, new Date())}
                      </AppText>
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </>
        ) : (
          <>
            <View style={styles.section}>
              <AppText variant="heading" accessibilityRole="header">
                Live now
              </AppText>
              {streams.map((s) => (
                <StreamRow key={s.stream_id} stream={s} slug={slug} coverUrl={game.cover_art_url} />
              ))}
            </View>
            <Button label={`Go live with ${game.name}`} variant="secondary" onPress={goLive} />
          </>
        )}
      </View>
    </ScrollView>
  );
}

function BackButton() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={goBack} style={styles.back}>
      <Ionicons name="chevron-back" size={26} color={colors.text} />
    </Pressable>
  );
}

/** "Play it" (GameTime's own games, in the browser) and the favorite toggle. */
function Actions({ game }: { game: DiscoverGame }) {
  const { favorite, problem, toggle } = useFavoriteGame(game.game_id);
  const playUrl = game.is_original ? game.play_url : null;
  return (
    <View style={styles.section}>
      <View style={styles.actions}>
        {playUrl ? (
          <Button
            label="Play it"
            accessibilityRole="link"
            onPress={() => Linking.openURL(playUrl).catch((error) => console.warn('Opening the game failed', error))}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={favorite ? 'In my games' : 'Add to my games'}
          accessibilityState={{ selected: !!favorite, disabled: favorite === undefined }}
          disabled={favorite === undefined}
          onPress={toggle}
          style={({ pressed }) => [styles.favorite, (pressed || favorite === undefined) && styles.pressed]}>
          <Ionicons name={favorite ? 'star' : 'star-outline'} size={20} color={colors.text} />
          <AppText variant="bodyStrong">{favorite ? 'In my games' : 'Add to my games'}</AppText>
        </Pressable>
      </View>
      {problem ? (
        <AppText variant="caption" accessibilityLiveRegion="polite">
          {problem}
        </AppText>
      ) : null}
    </View>
  );
}

/** One live stream. Opens the feed filtered to this game, at this stream (D4). */
function StreamRow({ stream, slug, coverUrl }: { stream: LiveStream; slug: string; coverUrl: string | null }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Watch ${stream.streamer_username}: ${stream.title}. ${formatViewerCount(stream.viewer_count)} watching`}
      onPress={() => router.push({ pathname: '/game/[slug]/watch', params: { slug, stream: stream.stream_id } })}
      style={({ pressed }) => [styles.stream, pressed && styles.pressed]}>
      <View style={[styles.thumb, { backgroundColor: `${stream.game_color}33` }]}>
        {coverUrl ? <Image source={{ uri: coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        <View style={styles.pill}>
          <LivePill viewerCount={stream.viewer_count} />
        </View>
      </View>
      <View style={styles.flex}>
        <AppText variant="bodyStrong" numberOfLines={2}>
          {stream.title}
        </AppText>
        <AppText variant="caption" color="textSecondary" numberOfLines={1}>
          {stream.streamer_username}
        </AppText>
      </View>
    </Pressable>
  );
}

function Card({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <AppText variant="heading" style={styles.center}>
        {title}
      </AppText>
      <AppText color="textSecondary" style={styles.center}>
        {body}
      </AppText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: spacing.xl },
  header: { gap: spacing.md, paddingBottom: spacing.xl },
  body: { gap: spacing.xl, paddingTop: spacing.xl },
  section: { gap: spacing.md },
  flex: { flex: 1 },
  back: { width: minTouchTarget, height: minTouchTarget, marginLeft: -spacing.md, alignItems: 'center', justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  cover: { width: 72, height: 72, borderRadius: radius.md },
  counts: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.live },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  favorite: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
  },
  stream: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  thumb: { width: 128, height: 72, borderRadius: radius.md, overflow: 'hidden' },
  pill: { position: 'absolute', top: spacing.xs, left: spacing.xs },
  person: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: minTouchTarget },
  card: { gap: spacing.md, padding: spacing.xl, borderRadius: radius.md, backgroundColor: colors.surface },
  center: { textAlign: 'center' },
  skeleton: { borderRadius: radius.md, backgroundColor: colors.surface },
  pressed: { opacity: 0.8 },
});
