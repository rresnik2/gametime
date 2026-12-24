import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { formatViewerCount, LivePill } from '@/components/ui/live-pill';
import { usePlaybackAllowed } from '@/features/feed/use-playback-allowed';
import { colors, radius, sidebarBreakpoint, spacing } from '@/theme/tokens';

import type { DiscoverGame, LiveStream } from './api';
import { useDiscover } from './use-discover';

const GAP = spacing.md;
const MIN_TILE = 150;

/** Tiles per row: 2 on phones, up to 6 on a wide window (wireframe X2). */
export function tileColumns(width: number): number {
  return Math.min(6, Math.max(2, Math.floor((width + GAP) / (MIN_TILE + GAP))));
}

/**
 * The Discover tab (P3-APP-08, hi-fi D1 and D1b, wireframe X2): the streams with the most viewers
 * in a sideways row, then every game with its live count. No search in the MVP (decision 032).
 */
export function DiscoverScreen() {
  const { games, streams, refreshing, refresh, retry } = useDiscover(usePlaybackAllowed());
  const { width: windowWidth } = useWindowDimensions();
  const wide = windowWidth >= sidebarBreakpoint;
  const [width, setWidth] = useState(0);
  const columns = tileColumns(width);
  const tileWidth = Math.floor((width - GAP * (columns - 1)) / columns);
  const covers = new Map(games.data.map((g) => [g.game_id, g.cover_art_url]));
  const failed = games.status === 'error' || streams.status === 'error';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.text} />}>
        <View style={styles.body} onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
          <AppText variant="display" accessibilityRole="header">
            Discover
          </AppText>

          {failed ? (
            <View style={styles.error} accessibilityLiveRegion="polite">
              <AppText variant="heading">
                {games.status !== 'error'
                  ? "Couldn't load who's live"
                  : streams.status !== 'error'
                    ? "Couldn't load the games"
                    : "Couldn't load Discover"}
              </AppText>
              <AppText color="textSecondary">Check your connection and try again.</AppText>
              <Button label="Try again" variant="secondary" onPress={retry} />
            </View>
          ) : null}

          {streams.status === 'loading' || streams.data.length > 0 ? (
            <View style={styles.section}>
              <AppText variant="heading" accessibilityRole="header">
                Live now
              </AppText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={wide}
                style={[styles.row, webScrollbar]}
                contentContainerStyle={styles.rowContent}>
                {streams.status === 'loading'
                  ? [0, 1, 2].map((i) => (
                      <View key={i} testID="live-skeleton" style={[styles.skeleton, wide ? styles.liveArtWide : styles.liveArt]} />
                    ))
                  : streams.data.map((s) => (
                      <LiveCard key={s.stream_id} stream={s} coverUrl={covers.get(s.game_id)} wide={wide} />
                    ))}
              </ScrollView>
            </View>
          ) : null}

          {width > 0 && (games.status === 'loading' || games.data.length > 0) ? (
            <View style={styles.section}>
              <AppText variant="heading" accessibilityRole="header">
                Games
              </AppText>
              <View style={styles.tiles}>
                {games.status === 'loading'
                  ? [0, 1, 2, 3].map((i) => (
                      <View key={i} testID="tile-skeleton" style={[styles.skeleton, styles.tileSkeleton, { width: tileWidth }]} />
                    ))
                  : games.data.map((g) => <GameTile key={g.game_id} game={g} width={tileWidth} wide={wide} />)}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** One stream in the row. Opens the feed at it. */
function LiveCard({ stream, coverUrl, wide }: { stream: LiveStream; coverUrl?: string | null; wide: boolean }) {
  const art = wide ? styles.liveArtWide : styles.liveArt;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Watch ${stream.streamer_username}, ${stream.game_name}: ${stream.title}. ${formatViewerCount(stream.viewer_count)} watching`}
      onPress={() => router.navigate({ pathname: '/', params: { stream: stream.stream_id } })}
      style={({ pressed }) => [styles.liveCard, { width: art.width }, pressed && styles.pressed]}>
      <View style={[styles.liveThumb, art, { backgroundColor: `${stream.game_color}33` }]}>
        {coverUrl ? <Image source={{ uri: coverUrl }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        <Avatar username={stream.streamer_username} uri={stream.streamer_avatar_url} size={44} />
        <View style={styles.pill}>
          <LivePill viewerCount={stream.viewer_count} />
        </View>
      </View>
      <AppText variant="bodyStrong" numberOfLines={1}>
        {stream.title}
      </AppText>
      <AppText variant="caption" color="textSecondary" numberOfLines={1}>
        {stream.streamer_username} · {stream.game_name}
      </AppText>
    </Pressable>
  );
}

/** One game: its cover (or its color), and how many are live. Opens the game page (P3-APP-09). */
function GameTile({ game, width, wide }: { game: DiscoverGame; width: number; wide: boolean }) {
  const live = game.live_count > 0 ? `${game.live_count} live` : 'No one live';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${game.name}${game.is_original ? ', made for GameTime' : ''}, ${live}`}
      onPress={() => router.push({ pathname: '/game/[slug]', params: { slug: game.slug } })}
      style={({ pressed }) => [styles.tile, { width }, pressed && styles.pressed]}>
      <View style={[styles.tileArt, wide && styles.tileArtWide, { backgroundColor: `${game.color}66` }]}>
        {game.cover_art_url ? (
          <Image source={{ uri: game.cover_art_url }} style={StyleSheet.absoluteFill} contentFit="cover" />
        ) : null}
        {game.is_original ? (
          <View style={styles.original}>
            <AppText variant="caption">Original</AppText>
          </View>
        ) : null}
      </View>
      <View style={styles.tileText}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {game.name}
        </AppText>
        <View style={styles.liveCount}>
          {game.live_count > 0 ? <View style={styles.dot} /> : null}
          <AppText variant="caption" color={game.live_count > 0 ? 'text' : 'textSecondary'}>
            {live}
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

// A mouse needs the row's scrollbar on a wide window; the browser's default is a white bar.
const webScrollbar =
  Platform.OS === 'web' ? ({ scrollbarColor: `${colors.border} transparent`, scrollbarWidth: 'thin' } as object) : null;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingHorizontal: spacing.xl, paddingVertical: spacing.lg },
  body: { gap: spacing.xl },
  section: { gap: spacing.md },
  // Cards scroll out to the screen's edges, past the page's padding.
  row: { marginHorizontal: -spacing.xl },
  rowContent: { gap: GAP, paddingHorizontal: spacing.xl, paddingBottom: spacing.xs },
  liveCard: { gap: spacing.xs },
  liveThumb: { borderRadius: radius.md, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  liveArt: { width: 200, height: 112 },
  liveArtWide: { width: 230, height: 130 },
  pill: { position: 'absolute', top: spacing.sm, left: spacing.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.surface },
  tileArt: { height: 84 },
  tileArtWide: { height: 110 },
  tileText: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.xxs },
  original: {
    position: 'absolute',
    top: spacing.sm,
    left: spacing.sm,
    backgroundColor: colors.scrim,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.sm,
  },
  liveCount: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.live },
  skeleton: { backgroundColor: colors.surface, borderRadius: radius.md },
  tileSkeleton: { height: 134 },
  error: { alignItems: 'center', gap: spacing.md, padding: spacing.xl, borderRadius: radius.md, backgroundColor: colors.surface },
  pressed: { opacity: 0.8 },
});
