import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui/app-text';
import { Avatar } from '@/components/ui/avatar';
import { GameChip } from '@/components/ui/game-chip';
import { colors, minTouchTarget, radius, spacing } from '@/theme/tokens';

import type { Profile, ProfileGame, ProfileStream } from './api';
import { countLabel, streamDay, streamLength } from './format';

/**
 * Opens a live stream in the Live tab's feed, which scrolls to it (or adds it to the top).
 * `dismissTo` goes back to the tabs already in the stack; `navigate` would push a second copy of
 * the tabs (and a second feed) on top of the profile.
 */
export function watchLive(streamId: string) {
  router.dismissTo({ pathname: '/', params: { stream: streamId } });
}

/** Avatar (with a tappable LIVE badge while streaming), name, bio and counts: P1, P2 and W4. */
export function ProfileHeader({
  profile,
  showStreamCount = true,
  avatarSize = 72,
}: {
  profile: Profile;
  showStreamCount?: boolean;
  avatarSize?: number;
}) {
  const { live } = profile;
  return (
    <View style={styles.header}>
      <View style={styles.identity}>
        {live ? (
          // The whole picture opens the stream: the badge alone is too small to tap.
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${profile.username} is live: watch`}
            onPress={() => watchLive(live.id)}>
            <Avatar username={profile.username} uri={profile.avatarUrl} size={avatarSize} />
            <View style={styles.liveBadge}>
              <AppText variant="stat">LIVE</AppText>
            </View>
          </Pressable>
        ) : (
          <Avatar username={profile.username} uri={profile.avatarUrl} size={avatarSize} />
        )}
        <View style={styles.names}>
          <AppText variant="title" accessibilityRole="header" numberOfLines={1}>
            {profile.username}
          </AppText>
          {profile.bio ? <AppText color="textSecondary">{profile.bio}</AppText> : null}
        </View>
      </View>
      <View style={styles.counts} accessible accessibilityRole="text">
        <AppText variant="bodyStrong">{countLabel(profile.followerCount, 'follower')}</AppText>
        <AppText variant="bodyStrong">{countLabel(profile.followingCount, 'following', 'following')}</AppText>
        {showStreamCount ? (
          <AppText variant="bodyStrong">{countLabel(profile.streamCount, 'stream')}</AppText>
        ) : null}
      </View>
    </View>
  );
}

export function ProfileGames({ title, games }: { title: string; games: ProfileGame[] }) {
  if (games.length === 0) return null;
  return (
    <View style={styles.section}>
      <AppText variant="heading">{title}</AppText>
      <View style={styles.chips}>
        {games.map((g) => (
          <GameChip key={g.id} name={g.name} color={g.color} />
        ))}
      </View>
    </View>
  );
}

/**
 * Title, game, day and length only (wireframe P2): no viewer stats, and no replays because the MVP
 * doesn't record video. A live stream opens the feed at it.
 */
export function RecentStreams({ streams, emptyText }: { streams: ProfileStream[]; emptyText: string }) {
  const now = new Date();
  return (
    <View style={styles.section}>
      <AppText variant="heading">Recent streams</AppText>
      {streams.length === 0 ? <AppText color="textSecondary">{emptyText}</AppText> : null}
      {streams.map((s) => {
        const live = s.status === 'live';
        const length = streamLength(s.startedAt, s.endedAt, now);
        const when = live ? 'live now' : [s.startedAt ? streamDay(s.startedAt, now) : null, length].filter(Boolean).join(' · ');
        const body = (
          <>
            {/* Solid red only while live; an ended stream gets a ring in its game's color (some games are red too). */}
            <View style={[styles.streamDot, live ? { backgroundColor: colors.live } : { borderWidth: 2, borderColor: s.game.color }]} />
            <View style={styles.streamText}>
              <AppText variant="bodyStrong" numberOfLines={1}>
                {s.title}
              </AppText>
              <AppText variant="caption" color={live ? 'live' : 'textSecondary'}>
                {s.game.name} · {when}
              </AppText>
            </View>
            {live ? <Ionicons name="play-circle" size={24} color={colors.live} /> : null}
          </>
        );
        return live ? (
          <Pressable
            key={s.id}
            accessibilityRole="button"
            accessibilityLabel={`${s.title}, ${s.game.name}, live now: watch`}
            onPress={() => watchLive(s.id)}
            style={({ pressed }) => [styles.stream, pressed && styles.pressed]}>
            {body}
          </Pressable>
        ) : (
          <View key={s.id} style={styles.stream} accessible>
            {body}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.md },
  identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  names: { flex: 1, gap: spacing.xs },
  liveBadge: {
    position: 'absolute',
    bottom: -6,
    alignSelf: 'center',
    backgroundColor: colors.liveFill,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderWidth: 2,
    borderColor: colors.background,
  },
  counts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs },
  section: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  stream: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: minTouchTarget,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  pressed: { opacity: 0.8 },
  streamDot: { width: 10, height: 10, borderRadius: 5 },
  streamText: { flex: 1, gap: spacing.xxs },
});
